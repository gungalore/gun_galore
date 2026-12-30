import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  type SellerChargeKind,
} from '@prisma/client';

// Chart-of-accounts names. The first match wins; the fallbacks keep the
// integration working in a Books org whose account was renamed. New seller
// Success Fee invoices prefer the explicit Success Fee Revenue account, while
// legacy Platform/Processing/Commission Revenue accounts remain valid.
const BUYER_FEE_ACCOUNT_NAMES = [
  'Success Fee Revenue',
  'Platform Fee Revenue',
  'Processing Fee Revenue',
  'Commission Revenue',
];
// The one liability account that holds every rand a buyer pays on the
// seller's or carrier's behalf (item price + courier freight). It must never
// post to the P&L: only our own fees are revenue.
//
// ⚠️ MUST BE A LIABILITY ("other_current_liability"). A cash-type account is
// rejected by Books on an invoice line (code 11016, "Involved account types
// are not applicable"). "Client Funds Payable (Trust)" is the live account;
// the older cash-type "Client Funds Payable" is kept only as a name fallback
// so a rename cannot strand the integration.
const CLIENT_FUNDS_ACCOUNT_NAMES = [
  'Client Funds Payable (Trust)',
  'Client Funds Payable Liability',
  'Client Funds Payable',
  'Client Funds',
  'Trust Funds Payable',
];
// The delivery margin we strip out of the shipping figure. Until the new
// account exists in the live org, fall back to the established delivery
// income accounts (and finally the fee account, with a warning).
const HANDLING_ACCOUNT_NAMES = [
  'Shipping Handling Revenue',
  'Delivery Handling Revenue',
  'Shipping Charge',
  'Delivery Revenue',
];
/**
 * Where a seller-failure recovery is recognised.
 *
 * A cancellation charge is not delivery income and not the platform fee, so
 * the preferred account is a named recovery/penalty income account. The
 * fallbacks keep the document creatable on an org whose chart does not yet
 * have one — the seller still sees the bill, and the operator can reclassify
 * it in Books.
 */
const SELLER_CHARGE_ACCOUNT_NAMES = [
  'Seller Recovery Revenue',
  'Seller Failure Recovery',
  'Seller Penalty Revenue',
  'Recovery Revenue',
  'Other Income',
  ...BUYER_FEE_ACCOUNT_NAMES,
];

/** What the seller-side invoice line is called, by ledger kind. */
const SELLER_CHARGE_LABELS: Record<SellerChargeKind, string> = {
  SHIPPING_VARIANCE: 'Courier re-weigh charge',
  SELLER_CANCELLED: 'Seller cancellation recovery',
  NO_DISPATCH: 'Seller non-dispatch recovery',
  NOT_DELIVERED: 'Seller non-delivery recovery',
  DEALER_TRANSFER_FAILED: 'Dealer transfer failure recovery',
};
/**
 * Agent/principal markers on every document a buyer or seller receives.
 *
 * The paperwork must say, on its face, whether a line is money ALL Outdoor only
 * COLLECTS for someone else (agent) or ALL Outdoor's OWN SUPPLY (principal),
 * so the accountant can read the split off the invoice instead of inferring it
 * from the chart of accounts. Item lines name the seller as the principal and
 * post to Client Funds Payable. `*` marks courier freight collected as agent,
 * also posted to Client Funds Payable. `**` marks ALL Outdoor's own supplies
 * (Success Fee, Platform Fee, shipping handling), posted to revenue. The notes
 * block on each document spells the capacities out.
 */
const AGENT_MARK = '*';
const PRINCIPAL_MARK = '**';
const SELLER_PRINCIPAL_SUFFIX = ' — Seller principal';
const SELLER_PRINCIPAL_LEGEND =
  "Seller principal supply — item prices are the sellers' own supplies. " +
  'ALL Outdoor collects them as disclosed agent; they are not ALL Outdoor revenue.';
const AGENT_LEGEND =
  '* Agent collections — courier freight is collected on behalf of the ' +
  'courier; it is not an ALL Outdoor supply.';
const PRINCIPAL_LEGEND =
  "** Principal supply — ALL Outdoor's own Platform Fee.";
const HANDLING_LEGEND =
  "** Principal supply — ALL Outdoor's own shipping handling fee.";
const SUCCESS_FEE_LEGEND =
  "** Principal supply — ALL Outdoor's own Success Fee.";
const DELIVERY_MARGIN_LEGEND =
  "** Principal supply — reversal of ALL Outdoor's own shipping handling fee.";

/** Keep item names under Zoho's line-name limit after the principal label. */
function sellerPrincipalItemName(title: string): string {
  const clean = title.length > 78 ? `${title.slice(0, 75)}…` : title;
  return `${clean}${SELLER_PRINCIPAL_SUFFIX}`;
}

// Where buyer cash actually lands. ABSA (account ending 5183) handles every
// transaction; the last four digits are the reliable identifier if the org
// renames it. The FNB account is the retired rail and only remains as a
// last-resort fallback. A liability cannot be a payment deposit account
// (Books silently reroutes it to Undeposited Funds), so the buyer payment
// must hit the bank and the liability is cleared by journals.
const BANK_ACCOUNT_NAMES = [
  'ABSA Business Account',
  'ABSA Business Cheque Account',
  'ABSA - 5183',
  'ABSA 5183',
];
const BANK_ACCOUNT_LAST4 = '5183';
const UNDEPOSITED_FUNDS_NAMES = ['Undeposited Funds'];
/**
 * Where the carrier's re-weigh SURCHARGE is expensed.
 *
 * Deliberately a list of plausible names rather than one: the chart of accounts
 * is the operator's, and a mismatch here must degrade to "not journalled, log a
 * warning" rather than failing the webhook path — the invoice to the seller
 * still recovers the money either way.
 */
const FREIGHT_EXPENSE_ACCOUNT_NAMES = [
  'Courier Freight Expense',
  'Freight & Courier Expense',
  'Freight and Courier Expense',
  'Courier Expense',
  'Courier & Freight',
  'Shipping Expense',
  'Freight Expense',
  'Freight Out',
  'Cost of Goods Sold',
];

/**
 * Bob Go is a PREPAID wallet: the bank pays a top-up, and Bob Go deducts
 * courier charges from that float. A shipment therefore credits this asset,
 * never the bank. Reconciled to Bob Go's monthly statement.
 */
const BOBGO_PREPAID_ACCOUNT_NAMES = [
  'Bob Go Prepaid Balance',
  'Bob Go Prepaid',
  'Courier Prepaid Balance',
  'Prepaid Expenses',
];

/** Hard ceiling on one Books call. A hung connection must not hold a cron. */
const ZOHO_TIMEOUT_MS = 20_000;
/** Total attempts for a retryable failure, including the first. */
const ZOHO_MAX_ATTEMPTS = 3;

/**
 * A Books failure that knows whether a retry could DUPLICATE work.
 *
 * `uncertain` is true when a WRITE may already have landed (timeout, network
 * drop, 5xx). Books has no idempotency key, so those are never retried
 * automatically: the caller records `zohoSyncStatus = UNCERTAIN` and a human
 * checks the Books UI before the retry button is used.
 */
export class ZohoTransportError extends Error {
  constructor(
    message: string,
    /** A retry might create a second document. */
    public readonly uncertain: boolean,
  ) {
    super(message);
    this.name = 'ZohoTransportError';
  }
}

/**
 * Zoho Books integration — accounting backend for ALL Outdoor.
 *
 * Design contract:
 *   - Buyer receives a Books-issued invoice for the checkout: seller-principal
 *     item lines, one consolidated Shipping line (agent for the courier) and
 *     one consolidated Shipping handling line (ALL Outdoor's own supply).
 *   - Item prices and carrier freight post to Client Funds Payable; shipping
 *     handling, Success Fees and other ALL Outdoor fees post to revenue.
 *   - Seller receives a Books-issued Tax Invoice for the Success Fee
 *     when verification approves. The H&G-style Reference field
 *     spells out "Sold for R X - R Y (Success Fee) = R Z Due to you".
 *   - When the seller payout fires, we mark the invoice paid in Books
 *     against the Client Funds Payable liability — closing the loop.
 *
 * Failure handling:
 *   - Every public method is fire-and-forget from the caller's
 *     perspective. We never block the user-facing flow on a Books API
 *     call — Books going down can't delay payouts or break checkout.
 *   - Each ALL Outdoor record (Transaction)
 *     has zohoSyncStatus + zohoSyncError + zohoSyncLastAttemptAt
 *     fields. On failure we write FAILED + the error message; the
 *     admin panel shows these + a retry button.
 *   - Feature-flag gated: ZOHO_BOOKS_ENABLED=false skips every API
 *     call (records get status SKIPPED). Lets us deploy code without
 *     touching the live Books account until we explicitly turn it on.
 *
 * Auth:
 *   - Long-lived refresh token in env. Access tokens cached in-memory
 *     for ~55 minutes (Zoho gives 1 hour, we refresh a bit early).
 *   - 401 responses force a refresh and one retry.
 */
@Injectable()
export class ZohoBooksService {
  private readonly logger = new Logger(ZohoBooksService.name);

  private readonly enabled: boolean;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly refreshToken: string;
  private readonly orgId: string;
  private readonly apiDomain: string;
  private readonly accountsDomain: string;

  // In-memory access-token cache. Access tokens are short-lived (1h);
  // we refresh on demand and cache until just before expiry.
  private cachedAccessToken: string | null = null;
  private cachedAccessTokenExpiresAt = 0; // epoch ms

  constructor(private readonly prisma: PrismaService) {
    // Feature flag — leave OFF (false) by default until we're ready
    // to push real documents to Books. Set ZOHO_BOOKS_ENABLED=true
    // in .env when going live.
    this.enabled = process.env.ZOHO_BOOKS_ENABLED === 'true';
    this.clientId = process.env.ZOHO_BOOKS_CLIENT_ID ?? '';
    this.clientSecret = process.env.ZOHO_BOOKS_CLIENT_SECRET ?? '';
    this.refreshToken = process.env.ZOHO_BOOKS_REFRESH_TOKEN ?? '';
    this.orgId = process.env.ZOHO_BOOKS_ORG_ID ?? '';
    this.apiDomain =
      process.env.ZOHO_BOOKS_API_DOMAIN ?? 'https://www.zohoapis.com';
    this.accountsDomain =
      process.env.ZOHO_BOOKS_ACCOUNTS_DOMAIN ?? 'https://accounts.zoho.com';

    if (this.enabled && !this.hasCredentials()) {
      this.logger.error(
        'ZOHO_BOOKS_ENABLED=true but credentials are missing — disabling.',
      );
    }

    if (this.enabled) {
      this.logger.log(
        `Zoho Books integration ENABLED (org ${this.orgId}, api ${this.apiDomain})`,
      );
    } else {
      this.logger.log(
        'Zoho Books integration DISABLED (set ZOHO_BOOKS_ENABLED=true to turn on)',
      );
    }
  }

  /** Public — used by health monitor + admin panel. */
  isEnabled(): boolean {
    return this.enabled && this.hasCredentials();
  }

  private hasCredentials(): boolean {
    return !!(
      this.clientId &&
      this.clientSecret &&
      this.refreshToken &&
      this.orgId
    );
  }

  // ─── Access token management ─────────────────────────────────────

  /**
   * Returns a valid access token. Cached in-memory for ~55 minutes;
   * refreshes from the long-lived refresh token when stale.
   *
   * Don't call externally — every public method on this service that
   * hits the API uses this internally.
   */
  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    // 60-second safety margin so we don't ship a token that expires
    // mid-request.
    if (this.cachedAccessToken && this.cachedAccessTokenExpiresAt > now + 60_000) {
      return this.cachedAccessToken;
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: this.refreshToken,
    });

    const res = await fetch(`${this.accountsDomain}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        `Zoho token refresh failed (${res.status}): ${text || res.statusText}`,
      );
    }

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
    };

    if (!data.access_token) {
      throw new Error(
        `Zoho token refresh returned no access_token: ${data.error ?? 'unknown'}`,
      );
    }

    // Cache. Zoho usually returns expires_in: 3600 (one hour).
    const expiresInMs = (data.expires_in ?? 3600) * 1000;
    this.cachedAccessToken = data.access_token;
    this.cachedAccessTokenExpiresAt = now + expiresInMs;
    this.logger.log(
      `Zoho access token refreshed (expires in ${Math.round(expiresInMs / 60000)}m)`,
    );
    return data.access_token;
  }

  // ─── Authenticated HTTP wrapper ──────────────────────────────────

  /**
   * Authenticated request to Zoho Books API.
   * Auto-prepends organization_id query param to every call.
   * On 401, forces a token refresh and retries once.
   */
  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    return this.requestInner<T>(method, path, body, 0);
  }

  /**
   * ⚠️ A BOOKS CALL MUST NOT HANG, AND MUST NOT BE SILENTLY RETRIED WHEN the
   * OUTCOME IS UNKNOWN.
   *
   * Before this, `fetch` had no signal: a stalled connection blocked the hourly
   * retry sweep (it awaits each document in turn) and anything else awaiting a
   * Books write. Now every call has a hard timeout, and the retry rule depends
   * on whether a retry could duplicate a document:
   *
   *   GET      — retried on a timeout, a network error, 429 and 5xx.
   *   POST/PUT/DELETE — retried ONLY on 429/503 (the request was refused, not
   *              processed). A timeout or 5xx means Books may already have
   *              created the invoice, so it is thrown as UNCERTAIN and the
   *              callers refuse to auto-retry it; a duplicate invoice is worse
   *              than a late one, and Books has no idempotency key.
   */
  private async requestInner<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body: unknown,
    attempt: number,
  ): Promise<T> {
    const token = await this.getAccessToken();
    // Books REST API requires organization_id as a query param on
    // every endpoint. We append it ourselves so callers don't have to
    // remember.
    const sep = path.includes('?') ? '&' : '?';
    const url = `${this.apiDomain}/books/v3${path}${sep}organization_id=${this.orgId}`;

    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(ZOHO_TIMEOUT_MS),
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    let res: Response;
    try {
      res = await fetch(url, init);
    } catch (err) {
      const message = (err as Error).message;
      if (method === 'GET' && attempt + 1 < ZOHO_MAX_ATTEMPTS) {
        await this.backoff(attempt);
        return this.requestInner<T>(method, path, body, attempt + 1);
      }
      // A write that timed out MAY have landed. Say so, loudly, in the error.
      throw new ZohoTransportError(
        `Zoho Books ${method} ${path} did not answer (${message})`,
        method !== 'GET',
      );
    }

    if (res.status === 401 && attempt === 0) {
      // Token cache thinks it's valid but Zoho disagrees — force
      // refresh and retry once.
      this.logger.warn('Zoho returned 401 — forcing token refresh');
      this.cachedAccessToken = null;
      this.cachedAccessTokenExpiresAt = 0;
      return this.requestInner<T>(method, path, body, attempt + 1);
    }

    // 429 / 503 are refusals, not partial work: safe to retry for any method.
    if (
      (res.status === 429 || res.status === 503) &&
      attempt + 1 < ZOHO_MAX_ATTEMPTS
    ) {
      const retryAfter = Number(res.headers.get('retry-after'));
      this.logger.warn(
        `Zoho Books ${method} ${path} answered ${res.status} — retrying (${
          Number.isFinite(retryAfter) && retryAfter > 0
            ? `after ${retryAfter}s`
            : `attempt ${attempt + 2}`
        })`,
      );
      await this.backoff(attempt, retryAfter);
      return this.requestInner<T>(method, path, body, attempt + 1);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ZohoTransportError(
        `Zoho Books ${method} ${path} failed (${res.status}): ${text || res.statusText}`,
        // A 5xx on a write is ambiguous; a 4xx is a definite refusal.
        method !== 'GET' && res.status >= 500,
      );
    }

    return (await res.json()) as T;
  }

  /** Exponential backoff, honouring a Retry-After when Zoho sends one. */
  private async backoff(attempt: number, retryAfterSec?: number): Promise<void> {
    const ms =
      Number.isFinite(retryAfterSec) && (retryAfterSec ?? 0) > 0
        ? Math.min(30_000, (retryAfterSec as number) * 1000)
        : 250 * 2 ** attempt;
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ─── Contact (customer) management ───────────────────────────────

  /**
   * Find-or-create the Books contact for a ALL Outdoor user.
   *
   * Strategy:
   *   - If user.zohoContactId is set, return it (already created).
   *   - Else create a new contact via API and save the returned ID
   *     onto the User record.
   *
   * Used for sellers (we invoice them for commission).
   *
   * Idempotent — concurrent calls for the same user are safe; the
   * unique constraint isn't enforced at DB level but the User row
   * update is atomic, and Zoho's create-contact returns 400 if a
   * duplicate email is detected, which we catch + look up by email.
   */
  async ensureContact(
    userId: string,
    fallbackEmail?: string,
  ): Promise<string | null> {
    if (!this.isEnabled()) return null;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        zohoContactId: true,
        email: true,
        firstName: true,
        lastName: true,
        username: true,
        phone: true,
        addrStreet: true,
        addrSuburb: true,
        addrCity: true,
        addrPostalCode: true,
        addrProvince: true,
      },
    });
    if (!user) return null;
    if (user.zohoContactId) return user.zohoContactId;

    const displayName =
      [user.firstName, user.lastName].filter(Boolean).join(' ') ||
      user.username ||
      fallbackEmail ||
      user.email;

    const payload = {
      contact_name: displayName,
      contact_type: 'customer',
      // Books treats this list as the people you can email invoices
      // to. We use the user's primary email.
      contact_persons: [
        {
          first_name: user.firstName ?? '',
          last_name: user.lastName ?? user.username ?? '',
          email: user.email,
          phone: user.phone ?? '',
          is_primary_contact: true,
        },
      ],
      // Address block — used as the bill-to on invoices.
      billing_address: {
        address: user.addrStreet ?? '',
        street2: user.addrSuburb ?? '',
        city: user.addrCity ?? '',
        state: user.addrProvince ?? '',
        zip: user.addrPostalCode ?? '',
        country: 'South Africa',
      },
      // Notes field — surfaces the ALL Outdoor user ID for the
      // accountant to cross-reference with our admin panel.
      notes: `ALL Outdoor user ID: ${user.id} / username: @${user.username ?? '(none)'}`,
    };

    type CreateContactResp = {
      contact?: { contact_id?: string };
      code?: number;
      message?: string;
    };
    let contactId: string | undefined;
    try {
      const resp = await this.request<CreateContactResp>(
        'POST',
        '/contacts',
        payload,
      );
      contactId = resp.contact?.contact_id;
      if (!contactId) {
        throw new Error(
          `Zoho Books contact create returned no contact_id: ${resp.message ?? 'unknown'}`,
        );
      }
    } catch (createErr) {
      // ⚠️ THE FALLBACK THIS DOCBLOCK HAS ALWAYS PROMISED. Books refuses a
      // duplicate contact email with a 400. Without this, a seller whose
      // contact already exists — created by hand in the Books UI, or by an
      // earlier attempt that created it but failed before saving the id — could
      // never be invoiced: every attempt failed, hourly, for as long as they
      // sold.
      const found = await this.request<{
        contacts?: Array<{ contact_id?: string }>;
      }>(
        'GET',
        `/contacts?email=${encodeURIComponent(user.email)}&contact_type=customer`,
      ).catch(() => null);
      const existingId = found?.contacts?.[0]?.contact_id;
      if (!existingId) throw createErr;
      contactId = existingId;
      this.logger.warn(
        `Books already had a contact for ${user.email} — reusing ${existingId} instead of failing`,
      );
    }

    // Save the ID on the user so we don't recreate next time.
    await this.prisma.user.update({
      where: { id: user.id },
      data: { zohoContactId: contactId },
    });

    this.logger.log(
      `Created Books contact ${contactId} for user ${user.id} (${displayName})`,
    );
    return contactId;
  }

  // ─── Account ID lookup ───────────────────────────────────────────

  /**
   * Find a Books Chart-of-Accounts account by name.
   * Used at startup time (or on first invoice) to resolve account
   * names like "Commission Revenue" or "Client Funds Payable" to the
   * Books account IDs the API needs.
   *
   * Cached in-memory after first lookup (account IDs don't change).
   */
  private accountIdCache: Map<string, string> = new Map();
  private accountRows: Array<{
    account_id?: string;
    account_name?: string;
    account_number?: string;
    account_type?: string;
  }> = [];

  async getAccountIdByName(accountName: string): Promise<string | null> {
    if (!this.isEnabled()) return null;
    const cached = this.accountIdCache.get(accountName);
    if (cached) return cached;

    await this.loadAccountCache();
    return this.accountIdCache.get(accountName) ?? null;
  }

  private async loadAccountCache(): Promise<void> {
    if (this.accountIdCache.size > 0) return;

    type ChartOfAccountsResp = {
      chartofaccounts?: Array<{
        account_id?: string;
        account_name?: string;
        account_number?: string;
        account_type?: string;
      }>;
    };
    const resp = await this.request<ChartOfAccountsResp>(
      'GET',
      '/chartofaccounts',
    );

    const accounts = resp.chartofaccounts ?? [];
    this.accountRows = accounts;
    // Cache them all while we have the list — we'll need several.
    for (const acc of accounts) {
      if (acc.account_id && acc.account_name) {
        this.accountIdCache.set(acc.account_name, acc.account_id);
      }
    }
  }

  /** First configured account name that exists in the Books chart. */
  private async resolveAccountId(names: string[]): Promise<string | null> {
    for (const name of names) {
      const id = await this.getAccountIdByName(name);
      if (id) return id;
    }
    return null;
  }

  /** Shipping Handling Revenue, with the historic fee-account fallback. */
  private async resolveHandlingAccountId(): Promise<string | null> {
    const exact = await this.resolveAccountId(HANDLING_ACCOUNT_NAMES);
    if (exact) return exact;
    const fallback = await this.resolveAccountId(BUYER_FEE_ACCOUNT_NAMES);
    if (fallback) {
      this.logger.warn(
        'No delivery income account in Books — shipping handling posted to the fee account',
      );
    }
    return fallback;
  }

  /**
   * The bank account buyer cash is deposited into: the ABSA business account
   * ending 5183. Resolution is deliberately generous — exact names first, then
   * any name containing "ABSA", then the account number's last four digits —
   * because Books account names get renamed while the account number does not.
   * The retired FNB account is only a fallback; Undeposited Funds is the last
   * resort (Books silently defaults there anyway).
   */
  private async resolveBankAccountId(): Promise<string | null> {
    const exact = await this.resolveAccountId(BANK_ACCOUNT_NAMES);
    if (exact) return exact;

    await this.loadAccountCache();

    const byBankName = this.accountRows.find((a) => /absa/i.test(a.account_name ?? ''));
    if (byBankName?.account_id) return byBankName.account_id;

    const byNumber = this.accountRows.find(
      (a) =>
        (a.account_number ?? '').replace(/\s+/g, '').endsWith(
          BANK_ACCOUNT_LAST4,
        ) || (a.account_name ?? '').includes(BANK_ACCOUNT_LAST4),
    );
    if (byNumber?.account_id) return byNumber.account_id;

    const legacyFnb = this.accountRows.find((a) =>
      /fnb/i.test(a.account_name ?? ''),
    );
    if (legacyFnb?.account_id) return legacyFnb.account_id;

    const anyBank = this.accountRows.find((a) => a.account_type === 'bank');
    if (anyBank?.account_id) return anyBank.account_id;

    return this.getAccountIdByName('Undeposited Funds');
  }

  // ─── Public document-creation methods ────────────────────────────
  // ZB-4 onwards wires these into the actual hooks. They're stubs
  // here so ZB-3 (this file) compiles cleanly + the integration
  // boundaries are documented.

  /**
   * Success Fee invoice: ALL Outdoor → Seller for the seller-paid
   * Marketplace Success Fee (and the existing auction seller share).
   * Called after the payment/release hooks that raise the document.
   *
   * Idempotent: skips if zohoCommissionInvoiceId already set.
   * Skips only when commissionZar is zero (legacy zero-fee rows). New
   * Marketplace rows now store the seller's Success Fee in commissionZar, and
   * auctions continue to store their seller share there. PRIVATE_ARRANGE and
   * DEALER_TRANSFER are NOT skipped when they bear a fee.
   *
   * On any error: writes FAILED status + error message to the
   * transaction row. Caller doesn't need to try/catch — this method
   * never throws.
   */
  async createCommissionInvoice(
    transactionId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        seller: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
          },
        },
        listing: {
          select: {
            title: true,
            referenceNumber: true,
          },
        },
      },
    });
    if (!tx) return;
    // Idempotency — if we've already created the invoice, no-op.
    if (tx.zohoCommissionInvoiceId) return;
    // ⚠️ A PREVIOUS ATTEMPT MAY HAVE LANDED IN BOOKS WITHOUT US SEEING THE
    // ANSWER (timeout / 5xx). Books has no idempotency key, so retrying would
    // create a second invoice. The marker is PER DOCUMENT — a buyer-invoice
    // timeout must not stop this one from retrying. A human checks the Books UI
    // and uses the retry action, which passes force.
    const uncertain = (tx.zohoUncertainDocs ?? []).includes('commission');
    if (uncertain && !opts.force) {
      this.logger.log(
        `Success Fee invoice for ${transactionId} left UNCERTAIN — not retried automatically`,
      );
      return;
    }
    if (uncertain && opts.force) {
      await this.clearUncertain(transactionId, 'commission');
    }
    // Zero-fee legacy rows have no seller-side tax document to raise. New
    // Marketplace sales carry their Success Fee in commissionZar and reach the
    // Success Fee invoice path below.
    if (tx.commissionZar <= 0) return;
    // A fee-bearing sale needs its seller document even when the Books rail
    // is dark. Record the skip loudly instead of returning with a null status,
    // which made this exact failure invisible.
    if (!this.isEnabled()) {
      await this.markDisabled(transactionId);
      return;
    }
    // FLOW-F4 (H21) — PRIVATE_ARRANGE was skipped here on the false premise
    // that "we don't hold funds / take commission on that flow". We DO:
    // fee.calculator charges the same commission on PA sales, so skipping the
    // invoice left every PA commission uninvoiced (revenue collected, never
    // recorded in Books). Operator decision: keep the commission AND invoice
    // it — PA now falls through to the standard commission-invoice path below.

    await this.markPending(transactionId);

    try {
      const contactId = await this.ensureContact(tx.seller.id, tx.seller.email);
      if (!contactId) {
        throw new Error('Could not resolve Books contact for seller');
      }

      const commissionRand = tx.commissionZar / 100;
      const listingPriceRand = tx.listingPrice / 100;
      const sellerPayoutRand = tx.sellerPayout / 100;
      const orderRef =
        tx.listing.referenceNumber ?? tx.id.slice(-8).toUpperCase();

      // Reference line that spells the maths out in plain language. The fee
      // moved to the seller for Marketplace sales, so every positive
      // commissionZar is presented as a Success Fee deduction.
      const reference = `Sold for ${this.formatRand(listingPriceRand)} - ${this.formatRand(commissionRand)} (Success Fee) = ${this.formatRand(sellerPayoutRand)} Due to you`;

      // Resolve our fee account so Books posts the income to the right
      // ledger row. Shared resolver, so a Books org that renamed
      // "Commission Revenue" to "Success Fee Revenue" keeps working via the
      // preferred list and its old-name fallbacks.
      const commissionAccountId = await this.resolveAccountId(
        BUYER_FEE_ACCOUNT_NAMES,
      );
      if (!commissionAccountId) {
        throw new Error(
          'No Success Fee revenue account found in Books chart-of-accounts',
        );
      }
      const today = new Date().toISOString().slice(0, 10);

      type CreateInvoiceResp = {
        invoice?: { invoice_id?: string; invoice_number?: string };
        code?: number;
        message?: string;
      };

      // The seller's invoice carries exactly one line: our seller-paid
      // Success Fee.
      const lineItems: Array<{
        name: string;
        description: string;
        rate: number;
        quantity: number;
        account_id: string;
      }> = [
        {
          name: `Success Fee ${PRINCIPAL_MARK}`,
          description: 'All Outdoor principal supply',
          rate: commissionRand,
          quantity: 1,
          account_id: commissionAccountId,
        },
      ];

      const payload = {
        customer_id: contactId,
        date: today,
        due_date: today,
        line_items: lineItems,
        notes: `${SUCCESS_FEE_LEGEND}\n${reference}.\nALL Outdoor transaction reference: ${orderRef}`,
        // Skip tax — we're pre-VAT. When VAT-registered this flips
        // to is_inclusive_tax: false + tax_id on each line.
      };

      const resp = await this.request<CreateInvoiceResp>(
        'POST',
        '/invoices',
        payload,
      );

      const invoiceId = resp.invoice?.invoice_id;
      if (!invoiceId) {
        throw new Error(
          `Books invoice create returned no invoice_id: ${resp.message ?? 'unknown'}`,
        );
      }

      // A draft never posts to the ledger and cannot be emailed. Mark sent
      // without emailing (the platform owns seller communication).
      await this.request<{ code?: number; message?: string }>(
        'POST',
        `/invoices/${invoiceId}/status/sent`,
        {},
      );

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoCommissionInvoiceId: invoiceId,
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      this.logger.log(
        `Created Success Fee invoice ${resp.invoice?.invoice_number ?? invoiceId} for tx ${transactionId} (R${commissionRand.toFixed(2)})`,
      );

      // The seller must actually receive their paperwork, not just have it
      // sitting in Books.
      await this.emailSellerInvoiceIfNeeded(transactionId);
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'commission');
    }
  }

  /**
   * The courier re-weighed the parcel and billed MORE than the buyer paid.
   *
   * ⚠️ THIS IS THE SELLER'S BILL, NOT OURS. Bob Go accepts the parcel and
   * charges the platform — there is no refusal to fall back on — and the buyer
   * paid the quoted figure and is never re-billed. The difference is the
   * seller's, recovered from their payout through the SellerCharge ledger
   * (kind SHIPPING_VARIANCE) and documented here, with the declared-versus-
   * billed reason on the line, because a seller is entitled to see what they
   * were charged and why.
   *
   * Idempotent on SellerCharge.zohoInvoiceId: a re-fired charge event reuses
   * the same document rather than raising a second one.
   *
   * Never throws — the debt exists in the ledger whether or not Books answers.
   */
  async createSellerChargeInvoice(
    sellerChargeId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> {
    if (!this.isEnabled()) return;
    const charge = await this.prisma.sellerCharge.findUnique({
      where: { id: sellerChargeId },
      select: {
        id: true,
        sellerId: true,
        transactionId: true,
        kind: true,
        amountCents: true,
        reason: true,
        zohoInvoiceId: true,
      },
    });
    if (!charge) return;
    if (charge.zohoInvoiceId) return;
    if (charge.amountCents <= 0) return;
    const doc =
      charge.kind === 'SHIPPING_VARIANCE' ? 'variance' : 'seller-charge';
    const tx = await this.prisma.transaction.findUnique({
      where: { id: charge.transactionId },
      select: { zohoUncertainDocs: true },
    });
    if ((tx?.zohoUncertainDocs ?? []).includes(doc) && !opts.force) return;
    if (opts.force) {
      await this.clearUncertain(charge.transactionId, doc);
    }

    const seller = await this.prisma.user.findUnique({
      where: { id: charge.sellerId },
      select: { id: true, email: true },
    });
    // No address, no document. The charge still stands and is still deducted.
    if (!seller?.email) return;

    try {
      const contactId = await this.ensureContact(seller.id, seller.email);
      if (!contactId) {
        throw new Error('Could not resolve Books contact for seller');
      }
      /**
       * A courier re-weigh is a carrier cost and posts to the delivery income
       * account. Every other seller charge is a failure recovery and must not
       * be presented as delivery income or as the platform fee.
       */
      const accountId =
        charge.kind === 'SHIPPING_VARIANCE'
          ? ((await this.resolveAccountId(HANDLING_ACCOUNT_NAMES)) ??
            (await this.resolveAccountId(BUYER_FEE_ACCOUNT_NAMES)))
          : ((await this.resolveAccountId(SELLER_CHARGE_ACCOUNT_NAMES)) ??
            (await this.resolveAccountId(BUYER_FEE_ACCOUNT_NAMES)));
      if (!accountId) {
        throw new Error(
          'No seller-recovery or delivery revenue account found in Books chart-of-accounts',
        );
      }

      const rand = charge.amountCents / 100;
      const today = new Date().toISOString().slice(0, 10);
      const reason = (
        charge.reason ?? SELLER_CHARGE_LABELS[charge.kind]
      ).slice(0, 500);
      const lineName = SELLER_CHARGE_LABELS[charge.kind] ?? 'Seller charge';

      type CreateInvoiceResp = {
        invoice?: { invoice_id?: string; invoice_number?: string };
        code?: number;
        message?: string;
      };

      const resp = await this.request<CreateInvoiceResp>('POST', '/invoices', {
        customer_id: contactId,
        date: today,
        due_date: today,
        line_items: [
          {
            name: lineName,
            description: reason,
            rate: rand,
            quantity: 1,
            account_id: accountId,
          },
        ],
        notes:
          `${reason}\n` +
          `All Outdoor transaction reference: ${charge.transactionId
            .slice(-8)
            .toUpperCase()}\n` +
          'Recovery of costs caused by the seller failure — not a platform fee.',
      });

      const invoiceId = resp.invoice?.invoice_id;
      if (!invoiceId) {
        throw new Error(
          `Books invoice create returned no invoice_id: ${resp.message ?? 'unknown'}`,
        );
      }

      // A draft posts to nothing and cannot be emailed.
      await this.request<{ code?: number; message?: string }>(
        'POST',
        `/invoices/${invoiceId}/status/sent`,
        {},
      );

      // The id lands BEFORE the email attempt: if sending fails, the document
      // still exists and the ledger still points at it.
      await this.prisma.sellerCharge.update({
        where: { id: charge.id },
        data: { zohoInvoiceId: invoiceId },
      });
      this.logger.log(
        `Raised seller charge invoice ${resp.invoice?.invoice_number ?? invoiceId} ` +
          `for ${charge.kind} charge ${charge.id} (R${rand.toFixed(2)})`,
      );

      // Best-effort. Zoho refuses to email until the sender address is
      // confirmed on the org, which is an operator-side fix, not a reason to
      // lose the invoice id.
      await this.request('POST', `/invoices/${invoiceId}/email`, {}).catch(
        (err: Error) =>
          this.logger.warn(
            `Seller charge invoice ${invoiceId} created but not emailed: ${err.message}`,
          ),
      );
    } catch (err) {
      // An uncertain create here must not be retried by the hourly sweep
      // either — the invoice may exist.
      this.logger.error(
        `Seller charge invoice failed for ${sellerChargeId}: ${(err as Error).message}`,
      );
      await this.markFailed(charge.transactionId, err as Error, doc);
    }
  }

  /**
   * Compatibility wrapper for the courier-re-weigh call site. The generic
   * method branches the account and line wording by charge kind.
   */
  async createShippingVarianceInvoice(
    sellerChargeId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> {
    return this.createSellerChargeInvoice(sellerChargeId, opts);
  }

  /**
   * Buyer invoice: ALL Outdoor → Buyer for the WHOLE checkout, with the
   * principal/agent split made explicit on the document.
   *
   * The item is the seller's principal supply, collected by ALL Outdoor as
   * disclosed agent and posted to Client Funds Payable. Courier freight is also
   * collected for the courier in that liability. The buyer sees those as
   * clearly named lines. ALL Outdoor's own shipping handling (10%) is a
   * separate principal supply posted straight to Shipping Handling Revenue —
   * never to Client Funds Payable and never later moved by a hidden journal.
   * The Success Fee is on the seller invoice. A legacy or auction buyer
   * Platform Fee is ALL Outdoor's own income.
   *
   * Item + Shipping + Shipping handling (+ a legacy/auction buyer fee where
   * present) = buyerTotal, asserted before posting.
   *
   * Idempotent: skips if zohoBuyerInvoiceId already set. Never throws —
   * failures persist as FAILED on the transaction.
   */
  async createBuyerInvoice(
    transactionId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> {
    if (!this.isEnabled()) {
      await this.markDisabled(transactionId);
      return;
    }
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        buyer: { select: { id: true, email: true } },
        seller: { select: { username: true } },
        listing: { select: { title: true, referenceNumber: true } },
      },
    });
    if (!tx) return;
    if (tx.zohoBuyerInvoiceId) return; // already raised
    /**
     * ⚠️ ORDER CHILDREN NEVER GET THEIR OWN BUYER INVOICE (multi-item checkout,
     * 2026-11-27). Ordinary order children are covered by the single Order
     * invoice. A multi-item Peach PA is the exception: a seller's share is
     * captured only on acceptance, so accepted children are invoiced
     * individually below and declined (never captured) shares are not invoiced.
     */
    // Multi-item Peach PA exception: a seller's share is only captured when
    // that seller accepts. A declined share is never invoiced. Each CAPTURED
    // child raises its own invoice for item + delivery + allocated fee, while
    // the ordinary one-invoice-per-Order rule remains for immediate-charge
    // order children (which have no captured PA timestamp).
    if (
      tx.orderId &&
      !(tx.peachPreauthAuthorisedAt && tx.peachPreauthCapturedAt)
    ) {
      return;
    }
    // Same per-document UNCERTAIN guard as the commission invoice.
    const buyerUncertain = (tx.zohoUncertainDocs ?? []).includes('buyer');
    if (buyerUncertain && !opts.force) {
      this.logger.log(
        `Buyer invoice for ${transactionId} left UNCERTAIN — not retried automatically`,
      );
      return;
    }
    if (buyerUncertain && opts.force) {
      await this.clearUncertain(transactionId, 'buyer');
    }

    try {
      const contactId = await this.ensureContact(tx.buyer.id, tx.buyer.email);
      if (!contactId) {
        throw new Error('Could not resolve Books contact for buyer');
      }

      const cfpAccountId = await this.resolveAccountId(
        CLIENT_FUNDS_ACCOUNT_NAMES,
      );
      if (!cfpAccountId) {
        throw new Error(
          'Client Funds Payable account not found in Books chart-of-accounts',
        );
      }
      // A seller-paid Marketplace Success Fee is not part of the buyer's
      // invoice. Resolve fee revenue only for a legacy buyer-paid row or the
      // unchanged auction buyer share.
      const feeAccountId =
        tx.processingFee > 0
          ? await this.resolveAccountId(BUYER_FEE_ACCOUNT_NAMES)
          : null;
      if (tx.processingFee > 0 && !feeAccountId) {
        throw new Error(
          'No revenue account found in Books chart-of-accounts for buyer invoice',
        );
      }
      const handlingCents = Math.max(0, tx.shippingHandlingCents ?? 0);
      const handlingAccountId =
        handlingCents > 0 ? await this.resolveHandlingAccountId() : null;
      if (handlingCents > 0 && !handlingAccountId) {
        throw new Error(
          'No delivery income account found in Books chart-of-accounts for buyer invoice',
        );
      }

      const orderRef =
        tx.listing?.referenceNumber ?? tx.id.slice(-8).toUpperCase();
      const itemCents = tx.listingPrice;
      const shippingCents = Math.max(0, tx.shippingCost ?? 0);
      const itemRand = itemCents / 100;
      const shippingRand = shippingCents / 100;
      const handlingRand = handlingCents / 100;
      const feeRand = tx.processingFee / 100;

      // This invoice must state exactly what the buyer paid. If the row does
      // not foot, refuse to post a document that disagrees with itself —
      // FAILED is visible to the admin and the retry sweep, a wrong invoice is
      // not.
      const statedTotal =
        itemCents + shippingCents + handlingCents + tx.processingFee;
      if (statedTotal !== tx.buyerTotal) {
        throw new Error(
          `Line items (${statedTotal}c) do not equal buyerTotal (${tx.buyerTotal}c) for tx ${transactionId}`,
        );
      }

      const title = tx.listing?.title ?? 'Marketplace item';

      const lineItems: Array<{
        name: string;
        description: string;
        rate: number;
        quantity: number;
        account_id: string;
      }> = [
        {
          name: sellerPrincipalItemName(title),
          description: tx.seller?.username
            ? `Sold by @${tx.seller.username}`
            : 'Seller principal supply',
          rate: itemRand,
          quantity: 1,
          account_id: cfpAccountId,
        },
      ];
      if (shippingCents > 0) {
        lineItems.push({
          name: `Shipping ${AGENT_MARK}`,
          description: 'Courier freight collected for the courier',
          rate: shippingRand,
          quantity: 1,
          account_id: cfpAccountId,
        });
      }
      if (handlingCents > 0) {
        lineItems.push({
          name: `Shipping handling ${PRINCIPAL_MARK}`,
          description: 'ALL Outdoor delivery handling',
          rate: handlingRand,
          quantity: 1,
          account_id: handlingAccountId!,
        });
      }
      if (tx.processingFee > 0) {
        lineItems.push({
          name: `Platform Fee ${PRINCIPAL_MARK}`,
          description: '',
          rate: feeRand,
          quantity: 1,
          account_id: feeAccountId!,
        });
      }

      const today = new Date().toISOString().slice(0, 10);
      // No reference_number: Zoho prints it as a P.O.# block, which the
      // operator does not want on the invoice. The legend below explains the
      // market markers and names the seller as the principal for the items.
      const notesParts = [SELLER_PRINCIPAL_LEGEND];
      if (shippingCents > 0) notesParts.push(AGENT_LEGEND);
      if (handlingCents > 0) notesParts.push(HANDLING_LEGEND);
      if (tx.processingFee > 0) notesParts.push(PRINCIPAL_LEGEND);
      const trackingRef = tx.trackingReference?.trim();
      if (trackingRef) notesParts.push(`Shipment tracking: ${trackingRef}`);
      notesParts.push(`Ref: ${orderRef}`);
      const notes = notesParts.join('\n');

      type CreateInvoiceResp = {
        invoice?: { invoice_id?: string; invoice_number?: string };
        code?: number;
        message?: string;
      };
      const payload = {
        customer_id: contactId,
        date: today,
        line_items: lineItems,
        notes,
      };

      await this.markPending(transactionId);
      const resp = await this.request<CreateInvoiceResp>(
        'POST',
        '/invoices',
        payload,
      );
      const invoiceId = resp.invoice?.invoice_id;
      if (!invoiceId) {
        throw new Error(
          `Books buyer-invoice create returned no invoice_id: ${resp.message ?? 'unknown'}`,
        );
      }

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoBuyerInvoiceId: invoiceId,
          ...(handlingCents > 0 ? { zohoHandlingIncludedAt: new Date() } : {}),
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      this.logger.log(
        `Created buyer invoice ${resp.invoice?.invoice_number ?? invoiceId} for tx ${transactionId} (R${(itemRand + shippingRand + handlingRand + feeRand).toFixed(2)})`,
      );

      // A draft invoice never posts to the ledger. Mark it sent WITHOUT
      // emailing the buyer (the platform owns buyer-facing paperwork), then
      // settle it from the buyer funds we hold, so Books shows a paid invoice
      // rather than a permanently open draft.
      await this.finalizeBuyerInvoice(
        transactionId,
        invoiceId,
        contactId,
        orderRef,
      );

      // The buyer must actually receive their invoice.
      await this.emailBuyerInvoiceIfNeeded(transactionId);
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'buyer');
    }
  }

  /**
   * ONE invoice for a whole multi-item order.
   *
   * Shape from 2026-12-30: one line per item (seller principal), then ONE
   * consolidated Shipping line and ONE consolidated Shipping handling line for
   * the whole order. Courier tracking stays per parcel in each carrier freight
   * journal. A legacy Platform Fee line remains where present, and the invoice
   * total must equal what the buyer paid. The order's
   * `zohoBuyerInvoiceId` is the idempotency anchor; the buyer is emailed exactly
   * once (`zohoBuyerInvoiceEmailedAt`). Child transactions never raise their own
   * buyer invoice (guarded in createBuyerInvoice).
   */
  async createOrderBuyerInvoice(
    orderId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> {
    if (!this.isEnabled()) return;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: { select: { id: true, email: true } },
        transactions: {
          where: { refundOfId: null },
          include: {
            listing: { select: { title: true } },
            seller: { select: { username: true } },
          },
        },
      },
    });
    if (!order) return;
    if (order.zohoBuyerInvoiceId && !opts.force) return;

    try {
      const contactId = await this.ensureContact(
        order.buyer.id,
        order.buyer.email,
      );
      if (!contactId) throw new Error('Could not resolve Books contact for buyer');
      const cfpAccountId = await this.resolveAccountId(
        CLIENT_FUNDS_ACCOUNT_NAMES,
      );
      if (!cfpAccountId)
        throw new Error(
          'Client Funds Payable account not found in Books chart-of-accounts',
        );
      // New Marketplace orders carry no buyer fee. Only a legacy order or
      // an auction still has a buyer-side fee to resolve.
      const feeAccountId =
        order.processingFee > 0
          ? await this.resolveAccountId(BUYER_FEE_ACCOUNT_NAMES)
          : null;
      if (order.processingFee > 0 && !feeAccountId)
        throw new Error(
          'No revenue account found in Books chart-of-accounts for buyer invoice',
        );
      const shippingCents = order.transactions.reduce(
        (sum, tx) => sum + Math.max(0, tx.shippingCost ?? 0),
        0,
      );
      const handlingCents = order.transactions.reduce(
        (sum, tx) => sum + Math.max(0, tx.shippingHandlingCents ?? 0),
        0,
      );
      const handlingAccountId =
        handlingCents > 0 ? await this.resolveHandlingAccountId() : null;
      if (handlingCents > 0 && !handlingAccountId) {
        throw new Error(
          'No delivery income account found in Books chart-of-accounts for buyer invoice',
        );
      }

      const lineItems: Array<{
        name: string;
        description: string;
        rate: number;
        quantity: number;
        account_id: string;
      }> = [];
      let statedTotalCents = 0;
      for (const tx of order.transactions) {
        const title = tx.listing?.title ?? 'Marketplace item';
        const itemCents = tx.listingPrice;
        lineItems.push({
          name: sellerPrincipalItemName(title),
          description: tx.seller?.username
            ? `Sold by @${tx.seller.username}`
            : 'Seller principal supply',
          rate: itemCents / 100,
          quantity: 1,
          account_id: cfpAccountId,
        });
        statedTotalCents += itemCents;
      }
      // ONE shipping line and ONE handling line for the whole order, even
      // when its parcels come from different sellers.
      if (shippingCents > 0) {
        lineItems.push({
          name: `Shipping ${AGENT_MARK}`,
          description: 'Courier freight collected for the courier',
          rate: shippingCents / 100,
          quantity: 1,
          account_id: cfpAccountId,
        });
        statedTotalCents += shippingCents;
      }
      if (handlingCents > 0) {
        lineItems.push({
          name: `Shipping handling ${PRINCIPAL_MARK}`,
          description: 'ALL Outdoor delivery handling',
          rate: handlingCents / 100,
          quantity: 1,
          account_id: handlingAccountId!,
        });
        statedTotalCents += handlingCents;
      }
      if (order.processingFee > 0) {
        lineItems.push({
          name: `Platform Fee ${PRINCIPAL_MARK}`,
          description: '',
          rate: order.processingFee / 100,
          quantity: 1,
          account_id: feeAccountId!,
        });
        statedTotalCents += order.processingFee;
      }
      // FAIL CLOSED on a document that disagrees with what was charged.
      if (statedTotalCents !== order.buyerTotal) {
        throw new Error(
          `Order invoice lines (${statedTotalCents}c) do not equal order buyerTotal (${order.buyerTotal}c) for ${orderId}`,
        );
      }

      type CreateInvoiceResp = {
        invoice?: { invoice_id?: string; invoice_number?: string };
        code?: number;
        message?: string;
      };
      const payload = {
        customer_id: contactId,
        date: new Date().toISOString().slice(0, 10),
        line_items: lineItems,
        notes: [
          SELLER_PRINCIPAL_LEGEND,
          ...(shippingCents > 0 ? [AGENT_LEGEND] : []),
          ...(handlingCents > 0 ? [HANDLING_LEGEND] : []),
          ...(order.processingFee > 0 ? [PRINCIPAL_LEGEND] : []),
          ...(order.transactions.some((tx) => tx.trackingReference)
            ? [
                `Shipment tracking: ${order.transactions
                  .map((tx) => tx.trackingReference)
                  .filter(Boolean)
                  .join(', ')}`,
              ]
            : []),
          `Ref: ${order.orderReference ?? order.id.slice(-8).toUpperCase()}`,
        ].join('\n'),
      };
      const resp = await this.request<CreateInvoiceResp>(
        'POST',
        '/invoices',
        payload,
      );
      const invoiceId = resp.invoice?.invoice_id;
      if (!invoiceId) {
        throw new Error(
          `Books order-invoice create returned no invoice_id: ${resp.message ?? 'unknown'}`,
        );
      }
      const includedAt = new Date();
      await this.prisma.$transaction([
        this.prisma.order.update({
          where: { id: order.id },
          data: { zohoBuyerInvoiceId: invoiceId },
        }),
        ...(handlingCents > 0
          ? [
              this.prisma.transaction.updateMany({
                where: {
                  orderId: order.id,
                  shippingHandlingCents: { gt: 0 },
                  zohoHandlingIncludedAt: null,
                },
                data: { zohoHandlingIncludedAt: includedAt },
              }),
            ]
          : []),
      ]);
      // A draft never posts to the ledger — mark it sent (without emailing yet),
      // then email the buyer ONCE and stamp that delivery.
      await this.request('POST', `/invoices/${invoiceId}/status/sent`, {}).catch(
        (err: Error) =>
          this.logger.warn(
            `Order invoice ${invoiceId} created but not marked sent: ${err.message}`,
          ),
      );
      // Use the same explicit-recipient Zoho mail path as transaction
      // invoices. A bare `{}` email call uses the organisation sender, which
      // is an unverified legacy address on the live Books org and fails.
      await this.emailOrderBuyerInvoiceIfNeeded(order.id);
      this.logger.log(
        `Created order buyer invoice ${resp.invoice?.invoice_number ?? invoiceId} for ${orderId} (R${(order.buyerTotal / 100).toFixed(2)})`,
      );
    } catch (err) {
      this.logger.error(
        `Order buyer invoice for ${orderId} failed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * LEGACY path for buyer invoices issued before 2026-12-30: strips the
   * delivery handling margin out of Client Funds Payable.
   *
   * The buyer invoice raises ONE Delivery line (freight + margin) against the
   * liability, because the buyer must not see our margin itemised. This
   * journal moves only the margin slice to Shipping Handling Revenue, leaving
   * the carrier's pure rate as the remaining liability to be cleared by the
   * Bob Go expense.
   *
   * Idempotent: skips if the margin is already on the invoice
   * (zohoHandlingIncludedAt), if zohoHandlingJournalId is set, or if there is
   * no margin. New invoices never call this.
   * Never throws — failures persist as FAILED on the transaction.
   */
  async createHandlingJournal(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { select: { referenceNumber: true } },
      },
    });
    if (!tx) return;
    // New-format invoices already credit Shipping Handling Revenue directly.
    // The journal is now only for invoices issued under the old one-line
    // delivery format.
    if (tx.zohoHandlingIncludedAt) return;
    if (tx.zohoHandlingJournalId) return;
    const handlingCents = Math.max(0, tx.shippingHandlingCents ?? 0);
    if (handlingCents <= 0) return;

    try {
      const cfpAccountId = await this.resolveAccountId(
        CLIENT_FUNDS_ACCOUNT_NAMES,
      );
      if (!cfpAccountId) {
        throw new Error(
          'Client Funds Payable account not found in Books chart-of-accounts',
        );
      }
      const handlingAccountId = await this.resolveHandlingAccountId();
      if (!handlingAccountId) {
        throw new Error(
          'No delivery income account found in Books chart-of-accounts',
        );
      }

      const orderRef =
        tx.listing?.referenceNumber ?? tx.id.slice(-8).toUpperCase();
      const amount = handlingCents / 100;
      const today = new Date().toISOString().slice(0, 10);

      type CreateJournalResp = {
        journal?: { journal_id?: string; journal_number?: string };
        message?: string;
      };
      const resp = await this.request<CreateJournalResp>('POST', '/journals', {
        journal_date: today,
        reference_number: `Delivery margin — ${orderRef}`.slice(0, 100),
        notes:
          'Delivery handling margin stripped from courier freight collected ' +
          `on the buyer's behalf (${orderRef}).`,
        line_items: [
          {
            account_id: cfpAccountId,
            debit_or_credit: 'debit',
            amount,
            description: `Delivery margin — ${orderRef}`,
          },
          {
            account_id: handlingAccountId,
            debit_or_credit: 'credit',
            amount,
            description: `Delivery margin — ${orderRef}`,
          },
        ],
      });
      const journalId = resp.journal?.journal_id;
      if (!journalId) {
        throw new Error(
          `Books journal create returned no journal_id: ${resp.message ?? 'unknown'}`,
        );
      }

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoHandlingJournalId: journalId,
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      this.logger.log(
        `Created delivery-margin journal ${resp.journal?.journal_number ?? journalId} for tx ${transactionId} (R${amount.toFixed(2)})`,
      );
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'journal');
    }
  }

  /**
   * Marks a draft buyer invoice as sent (no email) and applies payment from
   * Client Funds Payable. Idempotent: a zero-balance invoice is left alone,
   * and re-running after a partial failure is safe.
   */
  private async finalizeBuyerInvoice(
    transactionId: string,
    invoiceId: string,
    buyerContactId: string,
    orderRef: string,
  ): Promise<void> {
    type InvoiceResp = {
      invoice?: { status?: string; balance?: number; total?: number };
    };

    const before = await this.request<InvoiceResp>(
      'GET',
      `/invoices/${invoiceId}`,
    );
    const status = (before.invoice?.status ?? '').toLowerCase();
    if (status === 'void' || status === 'cancelled') {
      throw new Error(`Buyer invoice ${invoiceId} is ${status}`);
    }
    // POST /invoices/:id/status/sent changes the status without sending an
    // email (the email endpoint is /invoices/:id/email).
    if (status === 'draft') {
      await this.request<{ code?: number; message?: string }>(
        'POST',
        `/invoices/${invoiceId}/status/sent`,
      );
    }

    const after = await this.request<InvoiceResp>(
      'GET',
      `/invoices/${invoiceId}`,
    );
    const balance = Number(after.invoice?.balance ?? 0);
    if (balance > 0) {
      // ⚠️ THE CASH LANDS IN THE BANK, NOT IN THE LIABILITY. Books refuses a
      // liability as a payment deposit account and silently falls back to
      // Undeposited Funds, which strands the buyer's cash away from the bank
      // the payout journals credit. The liability is cleared by those
      // journals, not by this payment.
      const bankAccountId = await this.resolveBankAccountId();
      if (!bankAccountId) {
        throw new Error(
          'No bank account found in Books chart-of-accounts for buyer payment',
        );
      }
      const today = new Date().toISOString().slice(0, 10);
      // Customer-payment reference_number is capped at 50 chars by Books.
      const ref = `Platform charges — ${orderRef}`;
      type CreatePaymentResp = {
        payment?: { payment_id?: string };
        code?: number;
        message?: string;
      };
      const payment = await this.request<CreatePaymentResp>(
        'POST',
        '/customerpayments',
        {
          customer_id: buyerContactId,
          // Books' enum is lowercase 'others' (not 'Other').
          payment_mode: 'others',
          amount: balance,
          date: today,
          reference_number: ref.slice(0, 50),
          account_id: bankAccountId,
          invoices: [{ invoice_id: invoiceId, amount_applied: balance }],
          description: 'Buyer payment received into the business bank account',
        },
      );
      if (!payment.payment?.payment_id) {
        throw new Error(
          `Books buyer payment create returned no payment_id: ${payment.message ?? 'unknown'}`,
        );
      }
    }

    await this.prisma.transaction.update({
      where: { id: transactionId },
      data: {
        zohoSyncStatus: 'OK',
        zohoSyncError: null,
        zohoSyncLastAttemptAt: new Date(),
      },
    });
    this.logger.log(
      `Buyer invoice ${invoiceId} sent and settled into the bank for tx ${transactionId}`,
    );
  }

  /**
   * Re-finalise a buyer invoice that was created but never sent/settled.
   * Used by the hourly retry pass; the normal create path calls
   * finalizeBuyerInvoice directly.
   */
  async finalizeExistingBuyerInvoice(transactionId: string): Promise<void> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        buyer: { select: { id: true, email: true } },
        listing: { select: { referenceNumber: true } },
      },
    });
    if (!tx || !tx.zohoBuyerInvoiceId) return;
    try {
      const contactId = await this.ensureContact(tx.buyer.id, tx.buyer.email);
      if (!contactId) {
        throw new Error('Could not resolve Books contact for buyer');
      }
      const orderRef =
        tx.listing?.referenceNumber ?? tx.id.slice(-8).toUpperCase();
      await this.finalizeBuyerInvoice(
        transactionId,
        tx.zohoBuyerInvoiceId,
        contactId,
        orderRef,
      );
      // The invoice may have posted before the margin journal existed (e.g.
      // the journal call failed on the first pass). Idempotent.
      await this.createHandlingJournal(transactionId);
      // A prior pass may have settled the invoice but failed to email it.
      await this.emailBuyerInvoiceIfNeeded(transactionId);
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'buyer');
    }
  }

  /**
   * Bob Go carrier freight on a courier sale, paid from the bank on the
   * seller's behalf.
   *
   * One journal per physical parcel. The buyer invoice shows one consolidated
   * Shipping line, but the carrier's share (Transaction.shippingCost) sits in
   * Client Funds Payable and leaves it through this per-parcel journal:
   *
   *   Dr Client Funds Payable   (clears what we collected for the carrier)
   *   Cr ABSA business account   (the cash we actually paid Bob Go)
   *
   * ⚠️ NOT an Expense: an Expense's paid-through account is CREDITED, which
   * would increase a liability instead of clearing it. The vendor document was
   * also the reason the old recipe could never close the trust account.
   *
   * The tracking reference (and Bob Go shipment id, when present) is written on
   * the journal so the Bob Go statement can be matched line by line in an
   * audit. Non-courier sales (collection, dealer transfer, private arrangement)
   * have shippingCost = 0 and no journal.
   *
   * Idempotent: skips if zohoShippingJournalId is set. Never throws.
   */
  async createShippingCostJournal(transactionId: string): Promise<void> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { select: { title: true, referenceNumber: true } },
      },
    });
    if (!tx) return;
    if (tx.zohoShippingJournalId) return; // already recorded
    const carrierCents = Math.max(0, tx.shippingCost ?? 0);
    if (carrierCents <= 0) return; // no waybill on this sale
    if (!this.isEnabled()) {
      await this.markDisabled(transactionId);
      return;
    }

    try {
      const trustAccountId = await this.resolveAccountId(
        CLIENT_FUNDS_ACCOUNT_NAMES,
      );
      const prepaidAccountId = await this.resolveAccountId(
        BOBGO_PREPAID_ACCOUNT_NAMES,
      );
      if (!trustAccountId || !prepaidAccountId) {
        throw new Error(
          'Client Funds Payable or Bob Go Prepaid Balance account missing from Books',
        );
      }

      const orderRef =
        tx.listing?.referenceNumber ?? tx.id.slice(-8).toUpperCase();
      const trackingRef = tx.trackingReference?.trim() || 'tracking pending';
      const bobGoShipment = tx.carrierShipmentId?.trim() || null;
      const today = new Date().toISOString().slice(0, 10);
      const amount = carrierCents / 100;
      type CreateJournalResp = {
        journal?: { journal_id?: string; journal_number?: string };
        message?: string;
      };
      const resp = await this.request<CreateJournalResp>('POST', '/journals', {
        journal_date: today,
        // The tracking reference is the key Bob Go's monthly statement uses.
        // One journal per parcel makes that statement line directly matchable.
        reference_number: `Bob Go freight ${trackingRef} — ${orderRef}`.slice(
          0,
          100,
        ),
        notes:
          'Bob Go carrier freight consumed from the prepaid Bob Go wallet on ' +
          "the seller's behalf. Clears the freight collected in Client Funds " +
          'Payable against the Bob Go Prepaid Balance asset. ' +
          `Tracking reference: ${trackingRef}.` +
          (bobGoShipment ? ` Bob Go shipment ID: ${bobGoShipment}.` : ''),
        line_items: [
          {
            account_id: trustAccountId,
            debit_or_credit: 'debit',
            amount,
            description: `Carrier freight — tracking ${trackingRef} — ${orderRef}`,
          },
          {
            account_id: prepaidAccountId,
            debit_or_credit: 'credit',
            amount,
            description: `Carrier freight consumed from Bob Go float — tracking ${trackingRef}`,
          },
        ],
      });
      const journalId = resp.journal?.journal_id;
      if (!journalId) {
        throw new Error(
          `Books carrier journal create returned no journal_id: ${resp.message ?? 'unknown'}`,
        );
      }

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoShippingJournalId: journalId,
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      this.logger.log(
        `Created carrier-freight journal ${resp.journal?.journal_number ?? journalId} for tx ${transactionId} (R${amount.toFixed(2)})`,
      );
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'journal');
    }
  }

  /**
   * Hourly self-heal for commission invoices that previously had NO
   * automatic retry (only the manual /zoho-retry button): invoices whose
   * last sync FAILED (or stranded PENDING >1h — a crash between
   * markPending and the result). createCommissionInvoice is idempotent
   * (guarded on zohoCommissionInvoiceId), so re-firing a false negative is
   * a no-op. SKIPPED rows are deliberate decisions and are never retried.
   */
  async retryFailedRevenueDocs(limit = 25): Promise<void> {
    if (!this.isEnabled()) return;
    try {
      const staleFloor = new Date(Date.now() - 3_600_000);
      /**
       * ⚠️ THESE THREE ARE KEYED ON THE MISSING DOCUMENT, NOT ON zohoSyncStatus.
       *
       * `zohoSyncStatus` is ONE column shared by four documents (the seller
       * commission invoice, the buyer invoice, and the handling and freight
       * journals), and every writer sets it unconditionally — `markFailed`
       * writes FAILED, a success writes OK. The two invoice calls are fired in
       * PARALLEL (`void createCommissionInvoice(); void createBuyerInvoice()`),
       * so the ordinary failure mode is:
       *
       *   commission invoice FAILS → markFailed(FAILED)
       *   buyer invoice SUCCEEDS   → status OK
       *
       * The row now reads OK with `zohoCommissionInvoiceId` null, and the old
       * predicate — `id null AND status FAILED` — could never select it again.
       * The platform's own commission went uninvoiced, permanently, with a green
       * sync status on the Desk.
       *
       * Keying on the id closes it by construction: a document that does not
       * exist is retried whatever any other document last wrote. The id is set
       * on success, so a healthy row stops matching and costs nothing.
       *
       * The age floor keeps a burst from re-firing the same row on every tick;
       * `null` is included because a crash between `paidAt` and the first
       * `markPending` leaves no attempt stamp at all, and `{ lt }` alone does
       * not match NULL in SQL.
       */
      const retryWindow = [
        { zohoSyncLastAttemptAt: { lt: staleFloor } },
        { zohoSyncLastAttemptAt: null },
      ] as const;

       // Seller Success Fee invoice. `commissionZar > 0` covers new Marketplace
       // Success Fees and the existing auction seller share; zero-fee legacy
       // rows never enter this query.
      const missingCommission = await this.prisma.transaction.findMany({
        where: {
          paidAt: { not: null },
          commissionZar: { gt: 0 },
          zohoCommissionInvoiceId: null,
          OR: [...retryWindow],
        },
        select: { id: true },
        take: limit,
      });
      for (const t of missingCommission) {
        await this.createCommissionInvoice(t.id);
      }

      // Buyer invoice — the platform's supplies to the buyer. Guarded on
      // zohoBuyerInvoiceId inside the method, so re-firing is a no-op.
      const missingBuyerInvoices = await this.prisma.transaction.findMany({
        where: {
          paidAt: { not: null },
          zohoBuyerInvoiceId: null,
          // Ordinary order children are covered by the one Order invoice. The
          // exception is a multi-item Peach PA: each ACCEPTED/CAPTURED child
          // is invoiced on its own (the declined shares are never captured, so
          // they must never appear on an invoice or need a refund credit note).
          AND: [
            {
              OR: [
                { orderId: null },
                { peachPreauthCapturedAt: { not: null } },
              ],
            },
          ],
          OR: [...retryWindow],
        },
        select: { id: true },
        take: limit,
      });
      for (const t of missingBuyerInvoices) {
        await this.createBuyerInvoice(t.id);
      }

      // Seller-charge invoices that were never raised. The CHARGE is the
      // record of the debt; if it has no Books document, the seller has a debt
      // in our ledger that they have never been told about. This covers the
      // courier re-weigh, seller cancellation and the other failure kinds.
      const missingSellerChargeInvoices = await this.prisma.sellerCharge
        .findMany({
          where: {
            zohoInvoiceId: null,
            amountCents: { gt: 0 },
            waivedAt: null,
            createdAt: { lt: staleFloor },
          },
          select: { id: true },
          take: limit,
        })
        .catch(() => []);
      for (const c of missingSellerChargeInvoices) {
        await this.createSellerChargeInvoice(c.id);
      }

      // Refunded sales whose credit notes never landed. Both helpers are
      // incremental, so re-firing a partly-credited sale only credits the
      // remainder.
      const refundsToCredit = await this.prisma.transaction
        .findMany({
          where: { refundedAmount: { gt: 0 } },
          select: { id: true },
          take: limit,
        })
        .catch(() => []);
      for (const t of refundsToCredit) {
        await this.retryRefundCreditNotes(t.id);
      }

      // Buyer invoice created but not sent/settled (e.g. the payment call
      // failed after the invoice was raised). Balance-checked, so a re-run
      // on an already-paid invoice is a no-op.
      const unsettledBuyerInvoices = await this.prisma.transaction.findMany({
        where: {
          zohoBuyerInvoiceId: { not: null },
          OR: [
            { zohoSyncStatus: 'FAILED' },
            {
              zohoSyncStatus: 'PENDING',
              zohoSyncLastAttemptAt: { lt: staleFloor },
            },
          ],
        },
        select: { id: true },
        take: limit,
      });
      for (const t of unsettledBuyerInvoices) {
        await this.finalizeExistingBuyerInvoice(t.id);
      }

      // Carrier freight that never reached Books. Same id-keyed rule as the two
      // invoices above, with `shippingCost > 0` matching the method's own guard
      // (no waybill → no journal).
      const missingShippingJournals = await this.prisma.transaction.findMany({
        where: {
          paidAt: { not: null },
          shippingCost: { gt: 0 },
          zohoShippingJournalId: null,
          OR: [...retryWindow],
        },
        select: { id: true },
        take: limit,
      });
      for (const t of missingShippingJournals) {
        await this.createShippingCostJournal(t.id);
      }

      // Delivery margin journals. Multi-item orders are invoiced on the
      // parent, so their per-transaction handling journals (and any retry after
      // a Books failure) are driven by the transaction's own margin column.
      const missingHandlingJournals = await this.prisma.transaction.findMany({
        where: {
          paidAt: { not: null },
          shippingHandlingCents: { gt: 0 },
          zohoHandlingIncludedAt: null,
          zohoHandlingJournalId: null,
          OR: [...retryWindow],
        },
        select: { id: true },
        take: limit,
      });
      for (const t of missingHandlingJournals) {
        await this.createHandlingJournal(t.id);
      }

      // Documents that exist but were never delivered. The create methods
      // email inline; this catches a crash between create and send (status OK,
      // stamp null) and a send that failed.
      const unemailedBuyer = await this.prisma.transaction.findMany({
        where: {
          zohoBuyerInvoiceId: { not: null },
          zohoBuyerInvoiceEmailedAt: null,
          zohoSyncStatus: { in: ['OK', 'FAILED'] },
          zohoSyncLastAttemptAt: { lt: staleFloor },
        },
        select: { id: true },
        take: limit,
      });
      for (const t of unemailedBuyer) {
        await this.emailBuyerInvoiceIfNeeded(t.id);
      }

      const unemailedSeller = await this.prisma.transaction.findMany({
        where: {
          zohoCommissionInvoiceId: { not: null },
          zohoSellerInvoiceEmailedAt: null,
          zohoSyncStatus: { in: ['OK', 'FAILED'] },
          zohoSyncLastAttemptAt: { lt: staleFloor },
        },
        select: { id: true },
        take: limit,
      });
      for (const t of unemailedSeller) {
        await this.emailSellerInvoiceIfNeeded(t.id);
      }

      // Cart orders are invoiced on the parent Order, not on their child
      // Transactions. Their buyer invoice email has its own delivery stamp and
      // therefore its own retry path.
      const unemailedOrders = await this.prisma.order.findMany({
        where: {
          paidAt: { not: null },
          zohoBuyerInvoiceId: { not: null },
          zohoBuyerInvoiceEmailedAt: null,
        },
        select: { id: true },
        take: limit,
      });
      for (const o of unemailedOrders) {
        await this.emailOrderBuyerInvoiceIfNeeded(o.id);
      }

      if (
        missingCommission.length ||
        missingBuyerInvoices.length ||
        unsettledBuyerInvoices.length ||
        missingShippingJournals.length ||
        missingHandlingJournals.length ||
        unemailedBuyer.length ||
        unemailedSeller.length ||
        unemailedOrders.length
      ) {
        this.logger.log(
          `retryFailedRevenueDocs: re-fired ${missingCommission.length} Success Fee invoice(s) + ${missingBuyerInvoices.length} new buyer + ${unsettledBuyerInvoices.length} unsettled buyer + ${missingShippingJournals.length} carrier expense(s) + ${missingHandlingJournals.length} delivery margin journal(s) + ${unemailedBuyer.length} buyer email(s) + ${unemailedSeller.length} seller email(s) + ${unemailedOrders.length} order buyer email(s)`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `retryFailedRevenueDocs failed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * A write whose outcome we do NOT know — timed out, or answered 5xx.
   *
   * Books has no idempotency key, so the document may exist. The row is marked
   * UNCERTAIN, the automatic retry refuses it (see the create methods), and an
   * urgent alert asks a human to look in Books before pressing retry. A second
   * invoice is worse than a late one.
   */
  private async markUncertain(
    transactionId: string,
    err: Error,
    doc?: string,
  ): Promise<void> {
    const message = err.message.slice(0, 1000);
    this.logger.error(
      `Zoho Books outcome UNCERTAIN for tx ${transactionId}${
        doc ? ` (${doc})` : ''
      }: ${message}`,
    );
    try {
      if (doc) {
        // ⚠️ PER DOCUMENT. A buyer-invoice timeout must not stop the
        // commission invoice from retrying — they are different documents with
        // different consequences.
        const row = await this.prisma.transaction.findUnique({
          where: { id: transactionId },
          select: { zohoUncertainDocs: true },
        });
        const next = Array.from(
          new Set([...(row?.zohoUncertainDocs ?? []), doc]),
        );
        await this.prisma.transaction.update({
          where: { id: transactionId },
          data: {
            zohoUncertainDocs: next,
            zohoSyncStatus: 'UNCERTAIN',
            zohoSyncError: message,
            zohoSyncLastAttemptAt: new Date(),
          },
        });
      } else {
        await this.prisma.transaction.update({
          where: { id: transactionId },
          data: {
            zohoSyncStatus: 'UNCERTAIN',
            zohoSyncError: message,
            zohoSyncLastAttemptAt: new Date(),
          },
        });
      }
      const existing = await this.prisma.adminAlert.findFirst({
        where: {
          type: 'ZOHO_SYNC_UNCERTAIN',
          referenceId: transactionId,
          resolved: false,
        },
        select: { id: true },
      });
      if (!existing) {
        await this.prisma.adminAlert.create({
          data: {
            type: 'ZOHO_SYNC_UNCERTAIN',
            referenceId: transactionId,
            urgent: true,
            context:
              `A Zoho Books write for ${transactionId}${
                doc ? ` (${doc})` : ''
              } did not get an answer, so the document MAY exist: ${message.slice(
                0,
                300,
              )}. Check Books, then use the retry action. It is deliberately not ` +
              `retried automatically.`,
          },
        });
      }
    } catch {
      /* best effort — the alert is a courtesy; the status is the record */
    }
  }

  /** The document was retried (or confirmed absent): let it retry normally. */
  private async clearUncertain(
    transactionId: string,
    doc: string,
  ): Promise<void> {
    const row = await this.prisma.transaction
      .findUnique({
        where: { id: transactionId },
        select: { zohoUncertainDocs: true },
      })
      .catch(() => null);
    const next = (row?.zohoUncertainDocs ?? []).filter((d) => d !== doc);
    if (next.length === (row?.zohoUncertainDocs ?? []).length) return;
    await this.prisma.transaction
      .update({
        where: { id: transactionId },
        data: {
          zohoUncertainDocs: next,
          ...(next.length === 0 ? { zohoSyncStatus: null, zohoSyncError: null } : {}),
        },
      })
      .catch(() => undefined);
  }

  /**
   * SETTLE EVERY SELLER-SIDE DOCUMENT THIS PAYOUT DISCHARGES.
   *
   * ⚠️ THIS WAS THE HOLE. The commission invoice was raised on release and
   * settled only on the firearm dealer-transfer path and via the admin button,
   * so every ordinary courier sale left an open invoice to the seller and an
   * undischarged Client Funds Payable. A courier re-weigh invoice had no
   * settlement path at all. Both are settled here, at the moment the money
   * actually moves — which is the only moment either entry is true.
   */
  async settlePayoutDocuments(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    await this.markCommissionInvoicePaid(transactionId);
    await this.markSellerChargeInvoicesPaid(transactionId);
  }

  /**
   * Pay off a courier re-weigh invoice with the slices the payout ledger
   * collected. A charge can be recovered across more than one payout, so this
   * pays the DELTA between what has been recovered and what has already been
   * settled in Books — never the whole invoice optimistically.
   */
  private async markSellerChargeInvoicesPaid(
    transactionId: string,
  ): Promise<void> {
    const recoveries = await this.prisma.sellerChargeRecovery
      .findMany({
        where: {
          transactionId,
          // ⚠️ SETTLED, NOT RESERVED. RESERVED is written when the payout is
          // CLAIMED; if that payout then fails the recovery is released and the
          // debt returns to the ledger — while Books would already have been
          // told the invoice was paid. Only a completed payout proves the seller
          // was actually docked.
          status: 'SETTLED',
          charge: { zohoInvoiceId: { not: null } },
        },
        select: {
          amountCents: true,
          charge: {
            select: {
              id: true,
              zohoInvoiceId: true,
              zohoInvoicePaidCents: true,
              sellerId: true,
              amountCents: true,
            },
          },
        },
      })
      .catch(() => []);
    if (recoveries.length === 0) return;

    type ChargeRef = (typeof recoveries)[number]['charge'];
    const byCharge = new Map<
      string,
      { charge: ChargeRef; recovered: number }
    >();
    for (const r of recoveries) {
      const entry = byCharge.get(r.charge.id) ?? {
        charge: r.charge,
        recovered: 0,
      };
      entry.recovered += Math.max(0, r.amountCents);
      byCharge.set(r.charge.id, entry);
    }

    for (const { charge, recovered } of byCharge.values()) {
      try {
        const paid = Math.max(0, charge.zohoInvoicePaidCents);
        const target = Math.min(charge.amountCents, recovered);
        const slice = target - paid;
        if (slice <= 0 || !charge.zohoInvoiceId) continue;

        const seller = await this.prisma.user.findUnique({
          where: { id: charge.sellerId },
          select: { id: true, email: true },
        });
        if (!seller?.email) continue;
        const contactId = await this.ensureContact(seller.id, seller.email);
        if (!contactId) {
          throw new Error('Could not resolve Books contact for seller');
        }

        const trustAccountId = await this.resolveAccountId(
          CLIENT_FUNDS_ACCOUNT_NAMES,
        );
        const undepositedId = await this.resolveAccountId(
          UNDEPOSITED_FUNDS_NAMES,
        );
        if (!trustAccountId || !undepositedId) {
          throw new Error(
            'Client Funds Payable or Undeposited Funds account missing from Books',
          );
        }
        const amount = slice / 100;
        const today = new Date().toISOString().slice(0, 10);
        const orderRef = transactionId.slice(-8).toUpperCase();

        // The money is withheld from the seller's own payout, which sits in
        // Client Funds Payable — so clear the liability into Undeposited, then
        // settle the invoice from there. No bank movement between the two.
        await this.request('POST', '/journals', {
          journal_date: today,
          reference_number: `Seller charge recovered — ${orderRef}`.slice(0, 100),
          notes:
            'Seller charge recovered from the seller’s payout ' +
            '(deducted from Client Funds Payable).',
          line_items: [
            {
              account_id: trustAccountId,
              debit_or_credit: 'debit',
              amount,
              description: `Seller charge recovered — ${orderRef}`,
            },
            {
              account_id: undepositedId,
              debit_or_credit: 'credit',
              amount,
              description: `Seller charge recovered — ${orderRef}`,
            },
          ],
        });
        await this.request('POST', '/customerpayments', {
          customer_id: contactId,
          payment_mode: 'others',
          amount,
          date: today,
          reference_number: `Seller charge recovered — ${orderRef}`.slice(0, 50),
          account_id: undepositedId,
          invoices: [
            {
              invoice_id: charge.zohoInvoiceId,
              amount_applied: amount,
            },
          ],
          description: 'Seller charge settled from the seller payout',
        });
        await this.prisma.sellerCharge.update({
          where: { id: charge.id },
          data: { zohoInvoicePaidCents: target },
        });
        this.logger.log(
          `Settled seller charge invoice ${charge.zohoInvoiceId} for tx ${transactionId} (R${amount.toFixed(2)})`,
        );
      } catch (err) {
        this.logger.warn(
          `Could not settle the re-weigh invoice for charge ${charge.id}: ${(err as Error).message}`,
        );
      }
    }
  }

  /**
   * BUYER-SIDE CREDIT NOTE ON A REFUND.
   *
   * ⚠️ ONLY THE SELLER'S COMMISSION USED TO BE CREDITED. The buyer's invoice —
   * item and delivery into Client Funds Payable, the platform fee into revenue,
   * with a payment already applied at creation — stayed on the books as a
   * completed sale while the cash went back to the buyer. A partial refund sent
   * nothing at all to Books.
   *
   * Credits the DELTA between the cumulative refunded amount and what has
   * already been credited. A legacy/auction buyer Platform Fee goes back out of
   * revenue, while the embedded delivery margin is reversed proportionally out
   * of delivery income. Everything else reduces Client Funds Payable, so the
   * liability and revenue unwind together.
   */
  async createBuyerCreditNote(
    transactionId: string,
    refundedTotalCents: number,
    reason?: string,
  ): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        buyer: { select: { id: true, email: true } },
        listing: { select: { title: true, referenceNumber: true } },
        // Immediate-charge multi-item Orders carry the buyer invoice on the
        // parent. PA order children instead have their own captured-child
        // invoice (tx.zohoBuyerInvoiceId); a declined PA child has neither and
        // is never invoiced, so there is nothing to credit.
        order: { select: { id: true, zohoBuyerInvoiceId: true } },
      },
    });
    const buyerInvoiceId =
      tx?.zohoBuyerInvoiceId ?? tx?.order?.zohoBuyerInvoiceId ?? null;
    if (!tx || !buyerInvoiceId) return;
    if (tx.buyerTotal <= 0) return;

    const target = Math.min(
      Math.max(0, Math.round(refundedTotalCents)),
      tx.buyerTotal,
    );
    const already = Math.max(0, tx.zohoBuyerCreditNoteCents ?? 0);
    const delta = target - already;
    if (delta <= 0) return; // nothing new to credit

    try {
      const contactId = await this.ensureContact(tx.buyer.id, tx.buyer.email);
      if (!contactId) {
        throw new Error('Could not resolve Books contact for buyer');
      }
      const trustAccountId = await this.resolveAccountId(
        CLIENT_FUNDS_ACCOUNT_NAMES,
      );
      if (!trustAccountId) {
        throw new Error('Client Funds Payable account missing from Books');
      }

      // Cumulative proportional targets make several partial credits round to
      // exactly the same total as one full credit: the buyer invoice has a
      // gross Delivery line (carrier + margin), and the margin was moved to
      // delivery income by createHandlingJournal. A refund must therefore
      // reverse that margin slice too, or Client Funds Payable would go short.
      const cumulativeShare = (base: number) =>
        base <= 0 || tx.buyerTotal <= 0
          ? 0
          : Math.min(base, Math.round((base * target) / tx.buyerTotal));
      const alreadyShare = (base: number) =>
        base <= 0 || tx.buyerTotal <= 0
          ? 0
          : Math.min(base, Math.round((base * already) / tx.buyerTotal));
      const feeBase = Math.max(0, tx.processingFee ?? 0);
      const marginBase = Math.max(0, tx.shippingHandlingCents ?? 0);
      const feeShare = Math.max(
        0,
        cumulativeShare(feeBase) - alreadyShare(feeBase),
      );
      const fullMarginShare = Math.max(
        0,
        cumulativeShare(marginBase) - alreadyShare(marginBase),
      );
      // Guard against independent rounding making the two revenue slices
      // exceed the refund itself. The liability slice never goes negative.
      const marginShare = Math.min(
        fullMarginShare,
        Math.max(0, delta - feeShare),
      );
      const itemShare = delta - feeShare - marginShare;

      const feeAccountId =
        feeShare > 0
          ? await this.resolveAccountId(BUYER_FEE_ACCOUNT_NAMES)
          : null;
      if (feeShare > 0 && !feeAccountId) {
        throw new Error(
          'No revenue account found in Books chart-of-accounts for buyer refund fee',
        );
      }
      let handlingAccountId: string | null = null;
      if (marginShare > 0) {
        handlingAccountId = await this.resolveAccountId(HANDLING_ACCOUNT_NAMES);
        if (!handlingAccountId) {
          handlingAccountId = await this.resolveAccountId(
            BUYER_FEE_ACCOUNT_NAMES,
          );
          if (handlingAccountId) {
            this.logger.warn(
              'No delivery income account in Books — refunded delivery margin posted to the fee account',
            );
          }
        }
        if (!handlingAccountId) {
          throw new Error(
            'No delivery income account found in Books chart-of-accounts',
          );
        }
      }
      const orderRef =
        tx.listing?.referenceNumber ?? transactionId.slice(-8).toUpperCase();
      const why = (reason ?? 'Order refunded').slice(0, 200);
      const today = new Date().toISOString().slice(0, 10);

      const line_items = [
        {
          name: 'Item (seller principal) and courier freight — refunded',
          description: `${orderRef} — ${tx.listing?.title ?? 'item'} (${why})`,
          rate: itemShare / 100,
          quantity: 1,
          account_id: trustAccountId,
        },
        ...(feeShare > 0
          ? [
              {
                name: `Platform fee — refunded ${PRINCIPAL_MARK}`,
                description: `${orderRef} (${why})`,
                rate: feeShare / 100,
                quantity: 1,
                account_id: feeAccountId!,
              },
            ]
          : []),
        ...(marginShare > 0
          ? [
              {
                name: `Shipping handling — reversed ${PRINCIPAL_MARK}`,
                description: `${orderRef} (${why})`,
                rate: marginShare / 100,
                quantity: 1,
                account_id: handlingAccountId!,
              },
            ]
          : []),
      ];
      const legends = [SELLER_PRINCIPAL_LEGEND, AGENT_LEGEND];
      if (feeShare > 0) legends.push(PRINCIPAL_LEGEND);
      if (marginShare > 0) legends.push(DELIVERY_MARGIN_LEGEND);

      type CreateCreditNoteResp = {
        creditnote?: { creditnote_id?: string; creditnote_number?: string };
        message?: string;
      };
      const resp = await this.request<CreateCreditNoteResp>(
        'POST',
        '/creditnotes',
        {
          customer_id: contactId,
          reference_number: `Refund — ${orderRef}`.slice(0, 100),
          date: today,
          line_items,
          notes:
            `${legends.join('\n')}\n` +
            `Refund of ${this.formatRand(delta / 100)} on ${orderRef}.\n` +
            `Reason: ${why}\nALL Outdoor transaction reference: ${orderRef}`,
        },
      );
      const creditNoteId = resp.creditnote?.creditnote_id;
      if (!creditNoteId) {
        throw new Error(
          `Books credit-note create returned no creditnote_id: ${resp.message ?? 'unknown'}`,
        );
      }

      try {
        await this.request('POST', `/creditnotes/${creditNoteId}/invoices`, {
          invoices: [
            {
              invoice_id: buyerInvoiceId,
              amount_applied: delta / 100,
            },
          ],
        });
      } catch (applyErr) {
        // The note exists; applying it can be done in the Books UI.
        this.logger.warn(
          `Buyer credit note ${creditNoteId} created but apply-to-invoice failed: ${(applyErr as Error).message}`,
        );
      }

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoBuyerCreditNoteId: creditNoteId,
          zohoBuyerCreditNoteCents: target,
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      this.logger.log(
        `Credited buyer invoice for tx ${transactionId}: ${creditNoteId} (R${(
          delta / 100
        ).toFixed(2)})`,
      );
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'creditnote');
    }
  }

  /**
   * Force the courier re-weigh invoice for a transaction, by finding its charge.
   *
   * ⚠️ WITHOUT THIS, AN UNCERTAIN VARIANCE INVOICE WAS A DEAD END. The dossier
   * retry button knows a transaction id, not a SellerCharge id, so it could not
   * force this document — and the hourly sweep refuses an uncertain one by
   * design. That left SQL as the only way out for the one document that bills
   * the seller.
   */
  async retryVarianceInvoiceForTransaction(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const charge = await this.prisma.sellerCharge
      .findFirst({
        where: { transactionId, kind: 'SHIPPING_VARIANCE' },
        select: { id: true },
      })
      .catch(() => null);
    if (!charge) return;
    await this.createShippingVarianceInvoice(charge.id, { force: true });
  }

  /**
   * Force whichever seller-charge invoice this transaction owns.
   *
   * A seller-cancellation recovery is a separate Books document from the
   * courier-re-weigh one, and the dossier retry button only knows the
   * transaction id. This finds the charge with no invoice and forces it —
   * used for both the seller-cancellation invoice and the variance path.
   */
  async retrySellerChargeInvoiceForTransaction(
    transactionId: string,
  ): Promise<void> {
    if (!this.isEnabled()) return;
    const charges = await this.prisma.sellerCharge
      .findMany({
        where: { transactionId, zohoInvoiceId: null },
        select: { id: true },
      })
      .catch(() => []);
    for (const charge of charges) {
      await this.createSellerChargeInvoice(charge.id, { force: true });
    }
  }

  /**
   * Re-fire the credit notes a refund implies.
   *
   * Safe for any refunded sale: both helpers are proportional and incremental,
   * so an already-credited slice is a no-op. This is the retry path — a credit
   * note had none before, because the sweep only covered invoices and journals.
   */
  async retryRefundCreditNotes(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: { refundedAmount: true },
    });
    if (!tx || tx.refundedAmount <= 0) return;
    await this.createBuyerCreditNote(
      transactionId,
      tx.refundedAmount,
      'Refund retry',
    );
    // Proportional now, so a partial refund reverses its own share of the fee.
    await this.createCommissionCreditNote(
      transactionId,
      'Refund retry',
      tx.refundedAmount,
    );
  }

  /**
   * The carrier's re-weigh SURCHARGE is a cost we paid.
   *
   * The freight journal is built from the quote the buyer paid and cannot carry
   * it; the seller's re-weigh invoice records the recovery. Without this
   * journal the surcharge appears only as income and the Books freight expense
   * never matches the carrier's statement.
   *
   * Idempotent on zohoShippingVarianceJournalId. Skips (quietly, with a log)
   * when no freight expense account can be resolved rather than failing the
   * whole webhook path over a chart-of-accounts naming question.
   */
  async createShippingVarianceJournal(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        id: true,
        shippingCost: true,
        shipmentChargedCents: true,
        zohoShippingVarianceJournalId: true,
      },
    });
    if (!tx || tx.zohoShippingVarianceJournalId) return;
    const surcharge =
      Math.max(0, tx.shipmentChargedCents ?? 0) -
      Math.max(0, tx.shippingCost);
    if (surcharge <= 0) return;

    try {
      const expenseId = await this.resolveAccountId(
        FREIGHT_EXPENSE_ACCOUNT_NAMES,
      );
      const prepaidAccountId = await this.resolveAccountId(
        BOBGO_PREPAID_ACCOUNT_NAMES,
      );
      if (!expenseId || !prepaidAccountId) {
        this.logger.warn(
          `No freight expense / Bob Go prepaid account in Books — courier surcharge of ` +
            `R${(surcharge / 100).toFixed(2)} on ${transactionId} not journalled`,
        );
        return;
      }
      const amount = surcharge / 100;
      const orderRef = transactionId.slice(-8).toUpperCase();
      type CreateJournalResp = {
        journal?: { journal_id?: string; journal_number?: string };
        message?: string;
      };
      const resp = await this.request<CreateJournalResp>('POST', '/journals', {
        journal_date: new Date().toISOString().slice(0, 10),
        reference_number: `Courier re-weigh surcharge — ${orderRef}`.slice(
          0,
          100,
        ),
        notes:
          'The carrier re-weighed the parcel and billed more than the buyer ' +
          'paid. Consumed from the Bob Go prepaid float and recovered from ' +
          'the seller payout.',
        line_items: [
          {
            account_id: expenseId,
            debit_or_credit: 'debit',
            amount,
            description: `Courier re-weigh surcharge — ${orderRef}`,
          },
          {
            account_id: prepaidAccountId,
            debit_or_credit: 'credit',
            amount,
            description: `Courier re-weigh consumed from Bob Go float — ${orderRef}`,
          },
        ],
      });
      const journalId = resp.journal?.journal_id;
      if (!journalId) {
        throw new Error(
          `Books re-weigh journal returned no journal_id: ${resp.message ?? 'unknown'}`,
        );
      }
      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: { zohoShippingVarianceJournalId: journalId },
      });
      this.logger.log(
        `Journalled courier surcharge ${journalId} for tx ${transactionId} (R${amount.toFixed(2)})`,
      );
    } catch (err) {
      this.logger.error(
        `Courier surcharge journal failed for ${transactionId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Records payment against the Success Fee invoice using Client Funds
   * Payable as the source — effectively draining the held funds liability by
   * the Success Fee amount and marking the invoice as Paid in one Books
   * operation.
   *
   * Called after createCommissionInvoice (typically in the same
   * verification-APPROVED hook). Idempotent: skips if
   * zohoCommissionPaymentId already set, or if the invoice ID is
   * not yet set (createCommissionInvoice must run first).
   *
   * Like createCommissionInvoice, never throws — failures are
   * persisted as FAILED status on the transaction.
   */
  async markCommissionInvoicePaid(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        seller: { select: { id: true } },
      },
    });
    if (!tx) return;
    if (!tx.zohoCommissionInvoiceId) return; // invoice must exist first
    // A legacy zero-fee row has no seller fee to settle. Stamp a sentinel so
    // the payout batch stops re-reading it on every run.
    if (
      tx.commissionZar <= 0 &&
      !tx.zohoCommissionPaymentId &&
      !tx.zohoCommissionSettleJournalId
    ) {
      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoCommissionPaymentId: 'NOT_APPLICABLE',
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      return;
    }
    const needsJournal = !tx.zohoCommissionSettleJournalId;
    const needsPayment = !tx.zohoCommissionPaymentId;
    if (!needsJournal && !needsPayment) return; // already settled

    try {
      const sellerContactId = await this.ensureContact(tx.seller.id);
      if (!sellerContactId) {
        throw new Error('Could not resolve seller contact for payment');
      }

      const trustAccountId = await this.resolveAccountId(
        CLIENT_FUNDS_ACCOUNT_NAMES,
      );
      const undepositedId = await this.resolveAccountId(
        UNDEPOSITED_FUNDS_NAMES,
      );
      if (!trustAccountId || !undepositedId) {
        throw new Error(
          'Client Funds Payable or Undeposited Funds account missing from Books',
        );
      }

      // P0.7 (review fix) — settle what the INVOICE actually says, not a
      // recomputation from tx fields. Legacy pre-deploy invoices carry a
      // single commission-only line; reading the live balance is correct for
      // both cohorts and for any future line changes.
      type GetInvoiceResp = {
        invoice?: { balance?: number; total?: number; status?: string };
      };
      const inv = await this.request<GetInvoiceResp>(
        'GET',
        `/invoices/${tx.zohoCommissionInvoiceId}`,
      );
      let settleAmount = Number(inv.invoice?.balance ?? 0);
      if (settleAmount <= 0) {
        if (!needsJournal) {
          // Nothing outstanding and the liability was already cleared.
          await this.prisma.transaction.update({
            where: { id: transactionId },
            data: {
              zohoSyncStatus: 'OK',
              zohoSyncError: null,
              zohoSyncLastAttemptAt: new Date(),
            },
          });
          this.logger.log(
            `Success Fee invoice for tx ${transactionId} already has zero balance — nothing to do`,
          );
          return;
        }
        // Already paid externally, but the trust drain is missing (legacy row
        // from the broken deposit-account recipe). The commission is the only
        // line on the seller invoice.
        settleAmount = tx.commissionZar / 100;
        if (settleAmount <= 0) return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const orderRef = tx.id.slice(-8).toUpperCase();

      // 1. Clear the held-funds liability first: Dr Client Funds Payable,
      //    Cr Undeposited Funds. If the payment then fails, the retry picks
      //    up with the journal already guarded.
      if (needsJournal) {
        type CreateJournalResp = {
          journal?: { journal_id?: string; journal_number?: string };
          message?: string;
        };
        const journal = await this.request<CreateJournalResp>('POST', '/journals', {
          journal_date: today,
            reference_number: `Success Fee from held funds — ${orderRef}`.slice(0, 100),
          notes:
            'Seller Success Fee settled from funds collected on the ' +
            "seller's behalf (Client Funds Payable).",
          line_items: [
            {
              account_id: trustAccountId,
              debit_or_credit: 'debit',
              amount: settleAmount,
              description: `Success Fee from held funds — ${orderRef}`,
            },
            {
              account_id: undepositedId,
              debit_or_credit: 'credit',
              amount: settleAmount,
              description: `Success Fee from held funds — ${orderRef}`,
            },
          ],
        });
        const journalId = journal.journal?.journal_id;
        if (!journalId) {
          throw new Error(
            `Books Success Fee settlement journal returned no journal_id: ${journal.message ?? 'unknown'}`,
          );
        }
        await this.prisma.transaction.update({
          where: { id: transactionId },
          data: { zohoCommissionSettleJournalId: journalId },
        });
        this.logger.log(
          `Settled Success Fee liability ${journalId} for tx ${transactionId} (R${settleAmount.toFixed(2)})`,
        );
      }

      // 2. Clear the seller's A/R with a customer payment. Books refuses a
      //    liability as a deposit account and reroutes it to Undeposited
      //    Funds, so name that account explicitly; the journal above took the
      //    same amount out of the liability, so the pair nets to Dr trust /
      //    Cr A/R with no bank movement.
      if (needsPayment && settleAmount > 0) {
        type CreatePaymentResp = {
          payment?: { payment_id?: string };
          code?: number;
          message?: string;
        };
        const resp = await this.request<CreatePaymentResp>(
          'POST',
          '/customerpayments',
          {
            customer_id: sellerContactId,
            // Books' enum is lowercase 'others' (not 'Other').
            payment_mode: 'others',
            amount: settleAmount,
            date: today,
            reference_number: `Success Fee from held funds — ${orderRef}`.slice(0, 50),
            account_id: undepositedId,
            invoices: [
              {
                invoice_id: tx.zohoCommissionInvoiceId,
                amount_applied: settleAmount,
              },
            ],
            description:
              'Success Fee settled by draining buyer funds held in trust',
          },
        );
        const paymentId = resp.payment?.payment_id;
        if (!paymentId) {
          throw new Error(
            `Books payment create returned no payment_id: ${resp.message ?? 'unknown'}`,
          );
        }
        await this.prisma.transaction.update({
          where: { id: transactionId },
          data: { zohoCommissionPaymentId: paymentId },
        });
        this.logger.log(
          `Marked Success Fee invoice paid for tx ${transactionId} (R${settleAmount.toFixed(2)})`,
        );
      }

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
    } catch (err) {
      await this.markFailed(transactionId, err as Error);
    }
  }

  // ─── Status helpers ──────────────────────────────────────────────

  private async markPending(transactionId: string): Promise<void> {
    await this.prisma.transaction.update({
      where: { id: transactionId },
      data: {
        zohoSyncStatus: 'PENDING',
        zohoSyncLastAttemptAt: new Date(),
      },
    });
  }

  /**
   * There was nothing to raise or credit. DISTINCT from SKIPPED, which means
   * the Books rail is switched off — one is an expected no-op, the other is a
   * configuration gap, and the desk should not read them the same way.
   */
  private async markNothingToDo(
    transactionId: string,
    reason: string,
  ): Promise<void> {
    await this.prisma.transaction
      .update({
        where: { id: transactionId },
        data: {
          zohoSyncStatus: 'NOTHING_TO_DO',
          zohoSyncError: reason,
          zohoSyncLastAttemptAt: new Date(),
        },
      })
      .catch(() => undefined);
  }

  private async markSkipped(
    transactionId: string,
    reason: string,
  ): Promise<void> {
    await this.prisma.transaction.update({
      where: { id: transactionId },
      data: {
        zohoSyncStatus: 'SKIPPED',
        zohoSyncError: reason,
        zohoSyncLastAttemptAt: new Date(),
      },
    });
  }

  /**
   * The Books rail is intentionally dark until ZOHO_BOOKS_ENABLED=true. But a
   * paid sale that receives no invoice must not disappear silently: stamp the
   * transaction SKIPPED and raise one Desk alert per transaction so the
   * operator can enable Books and use /admin/transactions/:id/zoho-retry.
   */
  private async markDisabled(transactionId: string): Promise<void> {
    const reason =
      'Zoho Books is disabled (ZOHO_BOOKS_ENABLED is not true); no document was raised.';
    try {
      await this.markSkipped(transactionId, reason);
    } catch (err) {
      this.logger.warn(
        `Could not stamp Zoho-disabled status on tx ${transactionId}: ${(err as Error).message}`,
      );
    }

    try {
      const existing = await this.prisma.adminAlert.findFirst({
        where: {
          type: 'ZOHO_BOOKS_DISABLED',
          referenceId: transactionId,
          resolved: false,
        },
        select: { id: true },
      });
      if (existing) return;
      await this.prisma.adminAlert.create({
        data: {
          type: 'ZOHO_BOOKS_DISABLED',
          referenceId: transactionId,
          urgent: true,
          context:
            `Zoho Books is disabled, so no buyer invoice was raised for transaction ${transactionId}. ` +
            'Enable ZOHO_BOOKS_ENABLED and the ZOHO_BOOKS_* credentials, then use ' +
            `POST /api/admin/transactions/${transactionId}/zoho-retry to backfill it.`,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Could not raise Zoho-disabled alert for tx ${transactionId}: ${(err as Error).message}`,
      );
    }
  }

  private async markFailed(
    transactionId: string,
    err: Error,
    doc?: string,
  ): Promise<void> {
    // ⚠️ ONE PLACE DECIDES, SO NO CALL SITE CAN FORGET. A transport error whose
    // outcome is unknown is not a failure — the document may exist. Routing it
    // to markUncertain keeps the automatic retry off THAT document and puts a
    // human in front of the decision.
    if (err instanceof ZohoTransportError && err.uncertain) {
      await this.markUncertain(transactionId, err, doc);
      return;
    }
    const message = err.message.slice(0, 1000);
    this.logger.error(
      `Zoho Books sync FAILED for tx ${transactionId}: ${message}`,
    );
    try {
      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoSyncStatus: 'FAILED',
          zohoSyncError: message,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
    } catch (writeErr) {
      this.logger.error(
        `Could not write FAILED status to tx ${transactionId}: ${(writeErr as Error).message}`,
      );
    }
  }

  private formatRand(amount: number): string {
    // R 10,000 / R 1,500.50 / R 0.99 — matches H&G invoice style.
    // Use en-US locale so the thousands separator is a regular comma
    // (ASCII U+002C). Earlier version used en-ZA which gave us a
    // non-breaking space (U+00A0) — Zoho's PDF font doesn't have a
    // glyph for that and renders it as U+FFFD replacement character
    // ("R 10ï¿½000" instead of "R 10,000").
    const formatted = amount.toLocaleString('en-US', {
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    });
    return `R ${formatted}`;
  }

  /**
   * Credit Note for refund: reverses the Success Fee invoice when a
   * transaction is refunded by admin.
   *
   * Books semantics:
   *   - Credit Note is a tax document (the inverse of an Invoice)
   *   - Created against the seller (same contact as the original
   *     invoice), with one line item mirroring the commission
   *   - We then APPLY the credit note to the original invoice so
   *     Books shows the invoice as cancelled/refunded
   *
   * Idempotent: skips if zohoCreditNoteId already set.
   *
   * Skipped (with logged reason) if:
   *   - No original commission invoice exists (PRIVATE_ARRANGE
   *     refunds, or refunds of transactions that never reached
   *     verification-approved state)
   *   - Feature flag is off
   *
   * Never throws — failures persist as zohoSyncStatus=FAILED so
   * admin can retry from the dossier.
   */
  async createCommissionCreditNote(
    transactionId: string,
    refundReason?: string,
    refundedTotalCents?: number,
  ): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        seller: { select: { id: true, email: true } },
        listing: {
          select: { title: true, referenceNumber: true },
        },
      },
    });
    if (!tx) return;
    // A refund with nothing to reverse is not a failure — say so distinctly
    // (SKIPPED means "Books is off", which is a different fact).
    if (!tx.zohoCommissionInvoiceId) {
      await this.markNothingToDo(
        transactionId,
        'No commission invoice to credit (refund pre-approval or PRIVATE_ARRANGE)',
      );
      return;
    }
    if (tx.commissionZar <= 0) {
      await this.markNothingToDo(
        transactionId,
        'No seller fee to credit (zero-fee settlement advice)',
      );
      return;
    }
    // PROPORTIONAL, AND INCREMENTAL. This used to be full-refund-only ("the
    // helper isn't proportional"), which left the two sides of one refund
    // disagreeing: the buyer's note credited their fee share while the seller's
    // Success Fee stayed fully charged. Now each refund reverses its own share,
    // and a second refund credits only the next slice.
    const refunded = Math.min(
      Math.max(0, Math.round(refundedTotalCents ?? tx.buyerTotal)),
      tx.buyerTotal,
    );
    if (refunded <= 0) return;
    const targetCents = Math.min(
      tx.commissionZar,
      Math.round((tx.commissionZar * refunded) / tx.buyerTotal),
    );
    const alreadyCents = Math.max(0, tx.zohoCommissionCreditNoteCents ?? 0);
    const creditCents = targetCents - alreadyCents;
    if (creditCents <= 0) return; // nothing new to credit
    try {
      const contactId = await this.ensureContact(tx.seller.id, tx.seller.email);
      if (!contactId) {
        throw new Error('Could not resolve Books contact for seller');
      }
      const commissionAccountId = await this.resolveAccountId(
        BUYER_FEE_ACCOUNT_NAMES,
      );
      if (!commissionAccountId) {
        throw new Error(
          'No Success Fee revenue account found in Books chart-of-accounts',
        );
      }

      const commissionRand = creditCents / 100;
      const orderRef = tx.listing.referenceNumber ?? tx.id.slice(-8).toUpperCase();
      const reason = (refundReason ?? 'Transaction refunded by admin').slice(0, 200);
      // The seller invoice carries one Success Fee line, so the credit note
      // reverses exactly that revenue.
      const reference = `Refund — ${orderRef} (reversing Success Fee of ${this.formatRand(commissionRand)})`;
      const today = new Date().toISOString().slice(0, 10);

      type CreateCreditNoteResp = {
        creditnote?: { creditnote_id?: string; creditnote_number?: string };
        message?: string;
      };
      const payload = {
        customer_id: contactId,
        reference_number: reference,
        date: today,
        line_items: [
          {
            name: `Success Fee — refund ${PRINCIPAL_MARK}`,
            description: `${orderRef} — ${tx.listing.title} (${reason})`,
            rate: commissionRand,
            quantity: 1,
            account_id: commissionAccountId,
          },
        ],
        notes: `${SUCCESS_FEE_LEGEND}\n${reference}.\nALL Outdoor transaction reference: ${orderRef}\nReason: ${reason}`,
      };

      const resp = await this.request<CreateCreditNoteResp>(
        'POST',
        '/creditnotes',
        payload,
      );

      const creditNoteId = resp.creditnote?.creditnote_id;
      if (!creditNoteId) {
        throw new Error(
          `Books credit-note create returned no creditnote_id: ${resp.message ?? 'unknown'}`,
        );
      }

      // Apply the credit note against the original invoice so Books
      // shows the invoice as effectively cancelled — without this,
      // both rows sit independently and the seller's open-balance
      // doesn't zero out.
      try {
        await this.request<{ message?: string }>(
          'POST',
          `/creditnotes/${creditNoteId}/invoices`,
          {
            invoices: [
              {
                invoice_id: tx.zohoCommissionInvoiceId,
                // The note reverses the Success Fee, which is the only line
                // the seller invoice raised.
                amount_applied: commissionRand,
              },
            ],
          },
        );
      } catch (applyErr) {
        // Non-fatal — the credit note exists, admin can manually
        // apply it from the Books UI if this step failed. Log it
        // but don't reverse the whole operation.
        this.logger.warn(
          `Credit note ${creditNoteId} created but apply-to-invoice failed: ${(applyErr as Error).message}`,
        );
      }

      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: {
          zohoCreditNoteId: creditNoteId,
          zohoCommissionCreditNoteCents: targetCents,
          zohoSyncStatus: 'OK',
          zohoSyncError: null,
          zohoSyncLastAttemptAt: new Date(),
        },
      });
      this.logger.log(
        `Created Success Fee refund credit note ${resp.creditnote?.creditnote_number ?? creditNoteId} for tx ${transactionId} (R${commissionRand.toFixed(2)})`,
      );
    } catch (err) {
      await this.markFailed(transactionId, err as Error);
    }
  }

  // ─── Invoice email delivery ──────────────────────────────────────

  /**
   * Emails a Zoho invoice/document to its recipient.
   *
   * `to_mail_ids` must be supplied explicitly: Books' recipient resolution is
   * unreliable across contact records, and a duplicate/missing address fails
   * with code 1007.
   */
  private async emailInvoiceDocument(
    invoiceId: string,
    toEmail: string,
    subject: string,
    body: string,
  ): Promise<void> {
    await this.request<{ code?: number; message?: string }>(
      'POST',
      `/invoices/${invoiceId}/email`,
      {
        // Send from Zoho's own mail service, not the Books organisation's
        // personal/legacy sender address. Zoho replaces an unauthenticated
        // custom From with message-service@sender.zohobooks.com; setting this
        // false is what makes the send succeed without "email not confirmed".
        send_from_org_email_id: false,
        to_mail_ids: [toEmail],
        subject,
        body,
      },
    );
  }

  /**
   * Sends the buyer their invoice, once.
   *
   * Idempotent via zohoBuyerInvoiceEmailedAt. Never throws — a failed send is
   * written as FAILED so the hourly sweep can retry it without re-creating the
   * invoice.
   */
  async emailBuyerInvoiceIfNeeded(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        buyer: { select: { email: true } },
        listing: { select: { referenceNumber: true } },
      },
    });
    if (!tx || !tx.zohoBuyerInvoiceId || tx.zohoBuyerInvoiceEmailedAt) return;
    if (!tx.buyer?.email) {
      this.logger.warn(
        `Buyer invoice ${tx.zohoBuyerInvoiceId} not emailed — buyer has no email`,
      );
      return;
    }
    const orderRef =
      tx.listing?.referenceNumber ?? tx.id.slice(-8).toUpperCase();
    try {
      await this.emailInvoiceDocument(
        tx.zohoBuyerInvoiceId,
        tx.buyer.email,
        'Your ALL Outdoor invoice',
        `Thank you for your order ${orderRef}. Your invoice is attached.`,
      );
      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: { zohoBuyerInvoiceEmailedAt: new Date() },
      });
      this.logger.log(
        `Emailed buyer invoice ${tx.zohoBuyerInvoiceId} for tx ${transactionId}`,
      );
    } catch (err) {
      await this.markFailed(transactionId, err as Error, 'buyer');
    }
  }

  /**
   * Sends the buyer the single invoice for a cart Order, once.
   *
   * Order-level invoices live on `Order.zohoBuyerInvoiceId`, not on the child
   * transactions. Use Zoho's own sender (`send_from_org_email_id: false`) and
   * an explicit recipient, exactly like transaction invoices: the legacy
   * organisation sender is unverified on the live Books org. A failed send
   * leaves `zohoBuyerInvoiceEmailedAt` null for `retryFailedRevenueDocs`.
   *
   * Idempotent via zohoBuyerInvoiceEmailedAt. Never throws.
   */
  async emailOrderBuyerInvoiceIfNeeded(orderId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderReference: true,
        zohoBuyerInvoiceId: true,
        zohoBuyerInvoiceEmailedAt: true,
        buyer: { select: { email: true } },
      },
    });
    if (
      !order ||
      !order.zohoBuyerInvoiceId ||
      order.zohoBuyerInvoiceEmailedAt
    ) {
      return;
    }
    if (!order.buyer?.email) {
      this.logger.warn(
        `Order invoice ${order.zohoBuyerInvoiceId} not emailed — buyer has no email`,
      );
      return;
    }
    const orderRef =
      order.orderReference ?? order.id.slice(-8).toUpperCase();
    try {
      await this.emailInvoiceDocument(
        order.zohoBuyerInvoiceId,
        order.buyer.email,
        'Your ALL Outdoor invoice',
        `Thank you for your order ${orderRef}. Your invoice is attached.`,
      );
      await this.prisma.order.update({
        where: { id: orderId },
        data: { zohoBuyerInvoiceEmailedAt: new Date() },
      });
      this.logger.log(
        `Emailed order buyer invoice ${order.zohoBuyerInvoiceId} for order ${orderId}`,
      );
    } catch (err) {
      this.logger.warn(
        `Order invoice ${order.zohoBuyerInvoiceId} not emailed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Sends the seller their document — the auction fee invoice or the Marketplace
   * settlement advice — once.
   *
   * Idempotent via zohoSellerInvoiceEmailedAt. Never throws.
   */
  async emailSellerInvoiceIfNeeded(transactionId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        seller: { select: { email: true } },
        listing: { select: { referenceNumber: true } },
      },
    });
    if (!tx || !tx.zohoCommissionInvoiceId || tx.zohoSellerInvoiceEmailedAt) {
      return;
    }
    if (!tx.seller?.email) {
      this.logger.warn(
        `Seller invoice ${tx.zohoCommissionInvoiceId} not emailed — seller has no email`,
      );
      return;
    }
    const orderRef =
      tx.listing?.referenceNumber ?? tx.id.slice(-8).toUpperCase();
    try {
      await this.emailInvoiceDocument(
        tx.zohoCommissionInvoiceId,
        tx.seller.email,
        'Your ALL Outdoor seller document',
        `Your document for sale ${orderRef} is attached.`,
      );
      await this.prisma.transaction.update({
        where: { id: transactionId },
        data: { zohoSellerInvoiceEmailedAt: new Date() },
      });
      this.logger.log(
        `Emailed seller invoice ${tx.zohoCommissionInvoiceId} for tx ${transactionId}`,
      );
    } catch (err) {
      await this.markFailed(transactionId, err as Error);
    }
  }

  // ─── Health check ────────────────────────────────────────────────

  /**
   * Lightweight probe for /admin/health. Pings the /organizations
   * endpoint to confirm auth + connectivity. Used by ZB-11.
   */
  async healthCheck(): Promise<{
    ok: boolean;
    enabled: boolean;
    detail?: string;
  }> {
    if (!this.enabled) {
      return { ok: true, enabled: false, detail: 'disabled by feature flag' };
    }
    if (!this.hasCredentials()) {
      return { ok: false, enabled: true, detail: 'missing credentials' };
    }
    try {
      type OrgsResp = { organizations?: Array<{ organization_id?: string }> };
      const resp = await this.request<OrgsResp>('GET', '/organizations');
      const orgIds = resp.organizations?.map((o) => o.organization_id) ?? [];
      if (!orgIds.includes(this.orgId)) {
        return {
          ok: false,
          enabled: true,
          detail: `org ${this.orgId} not visible to credentials`,
        };
      }
      return { ok: true, enabled: true, detail: 'auth + org access verified' };
    } catch (err) {
      return {
        ok: false,
        enabled: true,
        detail: (err as Error).message,
      };
    }
  }
}
