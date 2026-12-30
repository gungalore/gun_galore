import { Injectable, Logger } from '@nestjs/common';
import {
  signParams,
  verifyFieldSignature,
  verifyWebhookHeaderSignature,
  classifyResultCode,
  classifyPayoutCode,
} from './peach-signature';
import {
  BANV_ACCOUNT_TYPE,
  type BanvFlag,
  type BanvMatches,
} from './peach-banks';

/**
 * PeachService — Peach Payments adapter (Checkout V2 pay-in + Payouts API
 * pay-out), the marketplace money rail (operator decision 2026-07-23).
 *
 * Public surface mirrors the prior StitchService so the rail-agnostic money
 * engine (markPaid amount-binding, refund arms, payout-due gating) is
 * unchanged: createCheckout / getPaymentStatus / refundPayment /
 * verifyWebhookSignature / parseWebhookEvent — plus createPayout (new).
 *
 * Contracts verified 2026-07-23 from developer.peachpayments.com:
 *   Auth (OAuth2 client-credentials, shared by checkout + payouts):
 *     POST {auth}/api/oauth/token { clientId, clientSecret, merchantId }
 *       → { access_token, expires_in }  (Bearer; cache + re-mint early)
 *     auth host  live https://dashboard.peachpayments.com
 *                sbx  https://sandbox-dashboard.peachpayments.com
 *   Checkout V2 (host live https://secure.peachpayments.com,
 *                     sbx  https://testsecure.peachpayments.com):
 *     POST {checkout}/v2/checkout  (Bearer)
 *       body (application/json, FLAT DOTTED keys — Peach's OpenAPI JSON
 *       example is {"authentication.entityId": "…"}; a nested
 *       {"authentication":{"entityId":…}} object is NOT parsed):
 *             authentication.entityId, merchantTransactionId(8-16),
 *             amount(DECIMAL ZAR number), currency, nonce, shopperResultUrl,
 *             notificationUrl?, cancelUrl?, defaultPaymentMethod?
 *       → { checkoutId, redirectUrl }   (redirect the buyer to redirectUrl)
 *     GET  {checkout}/v2/checkout/{checkoutId}/status  (Bearer)
 *     Result POST to shopperResultUrl == webhook shape (signed).
 *   Refund (host live https://api.peachpayments.com,
 *                sbx  https://testapi.peachpayments.com):
 *     POST {refund}/v1/checkout/refund  (SIGNED, form-urlencoded)
 *       body: authentication.entityId=…&amount=…&currency=ZAR&
 *             id=<original payment id>&paymentType=RF&signature=…
 *       ⚠️ The refund API is the classic (V1) surface: it takes flat dotted
 *       form fields, NOT a nested JSON `authentication` object — a nested body
 *       is answered "authentication.entityId may not be null". Its JSON
 *       RESPONSES also use flat dotted keys ("result.code"), unlike the nested
 *       V2 status response, so both shapes are read.
 *   Card Payments API (host live https://card.peachpayments.com,
 *                          sbx  https://sandbox-card.peachpayments.com):
 *     Used to capture (CP) or reverse (RV) a Checkout V2 pre-authorisation
 *     (paymentType=PA). It needs the Server-to-Server entity id + access token
 *     from Payments API → Server-to-Server — NOT the Checkout OAuth token.
 *     POST {card}/v1/payments/{paId}  (Bearer, form-urlencoded)
 *       entityId, paymentType=CP|RV, amount + currency for a partial or full
 *       one final capture (amount = accepted shares) or a full reversal (a
 *       full RV needs no amount). Partial reversal is NOT supported by Peach.
 *       → { id, referencedId, paymentType, result: { code, description } }
 *     GET  {card}/v3/query/?entityId=…&merchantTransactionId=…
 *       → { records: [...] } — the recovery path when a CP/RV response is lost.
 *     A pre-authorisation has a 7-day capture/reverse window and cannot be
 *     refunded; once captured it is refunded through the normal refund path.
 *   Payouts (host live https://payouts.peachpayments.com,
 *                 sbx  https://sandbox-payouts.peachpayments.com):
 *     POST {payouts}/api/merchants/{merchantId}/payouts (Bearer) — batch
 *       payouts[] array; integer cents; client-minted UUIDv4 payoutId.
 *     GET  {payouts}/api/merchants/{merchantId}/payouts/{payoutId}
 *
 * AMOUNTS: Peach uses DECIMAL ZAR (e.g. "150.00"). Our codebase is in
 * integer cents, so every outbound amount is (cents/100).toFixed(2) and
 * every inbound amount is Math.round(parseFloat(x)*100). This is the key
 * difference from the old Stitch adapter (which was integer cents).
 *
 * INERT until configured: with no PEACH_* env the service returns mock
 * checkouts / logs intents and never calls out, so nothing breaks before
 * the operator provisions credentials and flips PAYMENT_MODE=paygate.
 */

export interface PeachCheckout {
  /** Peach checkoutId — store it (peachCheckoutId); primary webhook match. */
  paymentId: string;
  /** Hosted checkout URL the buyer is redirected to. */
  redirectUrl: string;
  /** The 8-16 char merchant reference we minted (store on peachMerchantRef). */
  merchantReference: string;
}

export interface PeachPaymentResult {
  paymentId: string;
  merchantReference: string;
  status: string;
  amountCents: number;
  isSuccess: boolean;
  /** Checkout V2 paymentType ("DB", "PA"). Present on Peach status reads. */
  paymentType?: string;
}

export interface PeachCardResult {
  success: boolean;
  resultCode?: string;
  message?: string;
  /** Card API transaction id — the capture id for CP, the reversal id for RV. */
  id?: string;
  referencedId?: string;
  paymentType?: string;
}

export interface PeachCardTransactionSummary {
  id: string;
  referencedId?: string;
  paymentType?: string;
  resultCode?: string;
  amountCents?: number;
}

/**
 * Extra matching for the Card API recovery lookup.
 *
 * A multi-item order has ONE pre-authorisation covering the whole cart and
 * gets ONE final CP for accepted shares (or one full RV). A retry may still
 * see historical records of the same paymentType under the merchant
 * reference, so match the one for this authorisation:
 *   - amountCents: the accepted total captured (or full amount reversed)
 *   - referencedId: the pre-authorisation/payment id
 *   - excludeIds: legacy filter retained for callers that need it
 */
export interface PeachCardRecoveryMatch {
  amountCents?: number;
  referencedId?: string;
  excludeIds?: readonly string[];
}

export type PeachRefundReason =
  | 'DUPLICATE'
  | 'FRAUDULENT'
  | 'REQUESTED_BY_USER'
  | 'CANCELLED_PAYMENT';

export interface PeachPayoutBeneficiary {
  /** Client-minted UUIDv4 — Peach's payoutId; the caller stores it on the
   *  Transaction BEFORE the API call so the status webhook always matches. */
  payoutId: string;
  /** Peach bankName ENUM value (normaliseBankName in peach-banks.ts). */
  bankName: string;
  accountHolder: string;
  bankAccountNumber: string;
  branchCode: string;
  /** Integer ZAR cents — Payouts (unlike Checkout) is minor units. */
  amountCents: number;
  /** Beneficiary statement reference, 1-20 alphanumeric+space. */
  reference: string;
  /** Peach emails the proof-of-payout here (the seller). */
  proofEmail: string;
}

export interface PeachBanvRequest {
  accountNumber: string;
  branchCode: string;
  /** Our stored type: cheque | savings | transmission (mapped to Peach's enum). */
  accountType: string;
  /** SA ID number (13 digits). Never logged. */
  idNumber: string;
  initials?: string;
  lastName?: string;
}

const AUTH_HOST_LIVE = 'https://dashboard.peachpayments.com';
const AUTH_HOST_SBX = 'https://sandbox-dashboard.peachpayments.com';
const CHECKOUT_HOST_LIVE = 'https://secure.peachpayments.com';
const CHECKOUT_HOST_SBX = 'https://testsecure.peachpayments.com';
const REFUND_HOST_LIVE = 'https://api.peachpayments.com';
const REFUND_HOST_SBX = 'https://testapi.peachpayments.com';
const PAYOUTS_HOST_LIVE = 'https://payouts.peachpayments.com';
const PAYOUTS_HOST_SBX = 'https://sandbox-payouts.peachpayments.com';
const CARD_HOST_LIVE = 'https://card.peachpayments.com';
const CARD_HOST_SBX = 'https://sandbox-card.peachpayments.com';

@Injectable()
export class PeachService {
  private readonly logger = new Logger(PeachService.name);

  // OAuth client-credentials, from the Dashboard. Checkout and Payouts are
  // separately onboarded products and may issue different credentials; the
  // payout pair falls back to the checkout pair when only one is configured.
  private readonly clientId = process.env.PEACH_CLIENT_ID ?? '';
  private readonly clientSecret = process.env.PEACH_CLIENT_SECRET ?? '';
  private readonly merchantId = process.env.PEACH_MERCHANT_ID ?? '';
  private readonly entityId = process.env.PEACH_ENTITY_ID ?? '';
  // Server-to-Server / Card API credentials. Separate product/entity from
  // Checkout OAuth: the Card API rejects a Checkout bearer token.
  private readonly s2sEntityId = process.env.PEACH_S2S_ENTITY_ID ?? '';
  private readonly s2sAccessToken = process.env.PEACH_S2S_ACCESS_TOKEN ?? '';
  // Signing secret ("secret token") for checkout create + refund + result
  // signature verification.
  private readonly secret = process.env.PEACH_SECRET ?? '';
  // Checkout V2 webhook signing secret from the Dashboard's "Enable webhook
  // signing" control. This is separate from the classic Hosted Checkout secret
  // token above.
  private readonly webhookSecret = process.env.PEACH_WEBHOOK_SECRET ?? '';

  private readonly payoutClientId =
    process.env.PEACH_PAYOUT_CLIENT_ID || this.clientId;
  private readonly payoutClientSecret =
    process.env.PEACH_PAYOUT_CLIENT_SECRET || this.clientSecret;
  private readonly payoutMerchantId =
    process.env.PEACH_PAYOUT_MERCHANT_ID || this.merchantId;
  // Payout + BANV webhooks are configured in the Payouts product and can use
  // a different signing secret from Checkout.
  private readonly payoutWebhookSecret =
    process.env.PEACH_PAYOUT_WEBHOOK_SECRET || this.secret;

  private readonly live = process.env.PEACH_ENV === 'live';

  private readonly authHost = this.live ? AUTH_HOST_LIVE : AUTH_HOST_SBX;
  private readonly checkoutHost = this.live
    ? CHECKOUT_HOST_LIVE
    : CHECKOUT_HOST_SBX;
  private readonly refundHost = this.live ? REFUND_HOST_LIVE : REFUND_HOST_SBX;
  private readonly payoutsHost = this.live
    ? PAYOUTS_HOST_LIVE
    : PAYOUTS_HOST_SBX;
  private readonly cardHost = this.live ? CARD_HOST_LIVE : CARD_HOST_SBX;

  // Checkout is "configured" once we can both authenticate and sign.
  private readonly isConfigured = !!(
    this.clientId &&
    this.clientSecret &&
    this.merchantId &&
    this.entityId
  );
  // Payouts + bank-account verification (BANV) use the Payouts product's own
  // client pair where configured.
  private readonly payoutsConfigured = !!(
    this.payoutClientId &&
    this.payoutClientSecret &&
    this.payoutMerchantId
  );
  private readonly cardApiConfigured = !!(
    this.s2sEntityId &&
    this.s2sAccessToken
  );

  isCheckoutConfigured(): boolean {
    return this.isConfigured;
  }

  isCardApiConfigured(): boolean {
    return this.cardApiConfigured;
  }

  isPayoutsConfigured(): boolean {
    return this.payoutsConfigured;
  }

  /** collectDue consults this: enforce the BANV payout gate only when the
   *  BANV product can actually run (otherwise the manual admin review from
   *  the pre-Peach process remains the gate). */
  isBanvEnabled(): boolean {
    return this.payoutsConfigured;
  }

  // Cached bearer tokens: checkout and payouts can be different OAuth clients.
  private token: { value: string; expiresAt: number } | null = null;
  private payoutToken: { value: string; expiresAt: number } | null = null;

  constructor() {
    if (!this.isConfigured) {
      this.logger.warn(
        'Peach checkout not configured (PEACH_* env missing) — running in MOCK mode; no real charges.',
      );
    }
    if (this.live && this.isConfigured) {
      this.logger.log('Peach adapter: LIVE mode');
    }
  }

  // ─── OAuth ────────────────────────────────────────────────────────
  private async fetchToken(
    clientId: string,
    clientSecret: string,
    merchantId: string,
  ): Promise<{ value: string; expiresAt: number }> {
    const now = Date.now();
    const res = await fetch(`${this.authHost}/api/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret, merchantId }),
    });
    if (!res.ok) {
      throw new Error(`Peach oauth token ${res.status}: ${await res.text()}`);
    }
    const json = (await res.json()) as {
      access_token?: string;
      accessToken?: string;
      expires_in?: number;
      expiresIn?: number;
    };
    const value = json.access_token ?? json.accessToken;
    if (!value) throw new Error('Peach oauth: no access_token in response');
    const ttlSec = json.expires_in ?? json.expiresIn ?? 1800;
    return { value, expiresAt: now + ttlSec * 1000 };
  }

  private async getToken(): Promise<string> {
    const now = Date.now();
    if (this.token && this.token.expiresAt > now + 60_000) {
      return this.token.value;
    }
    this.token = await this.fetchToken(
      this.clientId,
      this.clientSecret,
      this.merchantId,
    );
    return this.token.value;
  }

  private async getPayoutToken(): Promise<string> {
    const now = Date.now();
    if (this.payoutToken && this.payoutToken.expiresAt > now + 60_000) {
      return this.payoutToken.value;
    }
    this.payoutToken = await this.fetchToken(
      this.payoutClientId,
      this.payoutClientSecret,
      this.payoutMerchantId,
    );
    return this.payoutToken.value;
  }

  /** Safe string extraction for webhook fields. Never emits "[object Object]". */
  private asString(value: unknown): string | undefined {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    return undefined;
  }

  private centsToDecimal(cents: number): string {
    return (Math.round(cents) / 100).toFixed(2);
  }
  private decimalToCents(amount: string | number | undefined): number {
    return Math.round(parseFloat(String(amount ?? '0')) * 100);
  }

  /**
   * Peach's TWO response dialects, in one place.
   *
   * V2 (Bearer/JSON) nests its result: { result: { code, description } }.
   * V1 (classic, signed) returns FLAT dotted keys: { "result.code": "…" }.
   * Reading only one shape silently classifies the other as "rejected" —
   * which is how a successful refund could be reported as a failure.
   */
  private resultField(
    json: Record<string, unknown>,
    field: 'code' | 'description',
  ): string | undefined {
    const flat = json[`result.${field}`];
    if (typeof flat === 'string') return flat;
    const nested = json.result;
    if (nested && typeof nested === 'object') {
      const v = (nested as Record<string, unknown>)[field];
      if (typeof v === 'string') return v;
    }
    // Some V1 error bodies put the code at the top level.
    const top = json[field];
    return typeof top === 'string' ? top : undefined;
  }

  /** 8–16 char unique merchant reference (Peach's merchantTransactionId
   *  constraint). "GG" + base36 millis + 4 random-ish chars from the index
   *  of the tx id keeps it unique without leaking the 25-char cuid. */
  private mintMerchantRef(txId: string): string {
    const t = Date.now().toString(36).toUpperCase(); // ~8 chars
    const tail = txId
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(-4)
      .toUpperCase();
    return `GG${t}${tail}`.slice(0, 16);
  }

  // ─── Nonce (unique per checkout create) ───────────────────────────
  private nonce(): string {
    return `${Date.now().toString(36)}${Math.round(Math.random() * 1e9).toString(36)}`;
  }

  // ─── Create checkout ──────────────────────────────────────────────
  async createCheckout(params: {
    amountZarCents: number;
    merchantTransactionId: string; // our tx id (used to derive the ref)
    shopperResultUrl: string;
    notificationUrl?: string;
    cancelUrl?: string;
    shopperName?: string | null;
    shopperEmail?: string | null;
    /**
     * Authorise now and capture later ("PA") instead of taking the money
     * immediately ("DB"). PA is card-only, so the checkout is locked to CARD.
     */
    preauth?: boolean;
  }): Promise<PeachCheckout> {
    const merchantReference = this.mintMerchantRef(
      params.merchantTransactionId,
    );

    if (!this.isConfigured) {
      this.logger.warn('Peach not configured — returning mock checkout');
      return {
        paymentId: `mock-${merchantReference}`,
        redirectUrl: '',
        merchantReference,
      };
    }

    // Checkout V2 authenticates with the OAuth Bearer token. Per Peach's
    // OpenAPI, the JSON body uses FLAT DOTTED keys ("authentication.entityId");
    // a nested authentication object is not read, which surfaces as a 404
    // "Channel not found" (their documented response for an invalid entity).
    // `amount` is DECIMAL ZAR (number), not cents.
    const body: Record<string, unknown> = {
      'authentication.entityId': this.entityId,
      merchantTransactionId: merchantReference,
      amount: Math.round(params.amountZarCents) / 100,
      currency: 'ZAR',
      paymentType: params.preauth ? 'PA' : 'DB',
      nonce: this.nonce(),
      shopperResultUrl: params.shopperResultUrl,
    };
    if (params.preauth) {
      body.defaultPaymentMethod = 'CARD';
      body.forceDefaultMethod = 'true';
    }
    if (params.notificationUrl) body.notificationUrl = params.notificationUrl;
    if (params.cancelUrl) body.cancelUrl = params.cancelUrl;

    // Peach validates the storefront Origin/Referer on checkout creation. This
    // is a server-to-server call, so forward the origin of the shopper result
    // URL; without it Peach returns 400 "Missing referer or origin header".
    let storefrontOrigin: string | undefined;
    try {
      storefrontOrigin = new URL(params.shopperResultUrl).origin;
    } catch {
      storefrontOrigin = undefined;
    }
    const res = await fetch(`${this.checkoutHost}/v2/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await this.getToken()}`,
        ...(storefrontOrigin
          ? {
              Origin: storefrontOrigin,
              Referer: `${storefrontOrigin}/`,
            }
          : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(
        `Peach createCheckout ${res.status}: ${await res.text()}`,
      );
    }
    const json = (await res.json()) as {
      checkoutId?: string;
      redirectUrl?: string;
      result?: { code?: string; description?: string };
    };
    if (!json.checkoutId || !json.redirectUrl) {
      throw new Error(
        `Peach createCheckout missing checkoutId/redirectUrl (result ${json.result?.code ?? '?'})`,
      );
    }
    return {
      paymentId: json.checkoutId,
      redirectUrl: json.redirectUrl,
      merchantReference,
    };
  }

  // ─── Query status ─────────────────────────────────────────────────
  async getPaymentStatus(checkoutId: string): Promise<PeachPaymentResult> {
    if (!this.isConfigured) throw new Error('Peach not configured');
    const res = await fetch(
      `${this.checkoutHost}/v2/checkout/${encodeURIComponent(checkoutId)}/status`,
      { headers: { Authorization: `Bearer ${await this.getToken()}` } },
    );
    if (res.status === 404) {
      return {
        paymentId: checkoutId,
        merchantReference: '',
        status: 'NOT_FOUND',
        amountCents: 0,
        isSuccess: false,
      };
    }
    if (!res.ok) {
      throw new Error(
        `Peach getPaymentStatus ${res.status}: ${await res.text()}`,
      );
    }
    const json = (await res.json()) as {
      id?: string;
      merchantTransactionId?: string;
      amount?: string | number;
      paymentType?: string;
      result?: { code?: string; description?: string };
    };
    const code = this.resultField(json as Record<string, unknown>, 'code');
    const bucket = classifyResultCode(code);
    return {
      // The refundable payment id is `id`; fall back to the checkoutId.
      paymentId: json.id ?? checkoutId,
      merchantReference: json.merchantTransactionId ?? '',
      status: code ?? 'UNKNOWN',
      amountCents: this.decimalToCents(json.amount),
      isSuccess: bucket === 'success',
      paymentType: json.paymentType,
    };
  }

  // ─── Refund ───────────────────────────────────────────────────────
  async refundPayment(
    paymentId: string,
    amountZarCents: number,
  ): Promise<{ success: boolean; resultCode?: string; message?: string }> {
    if (!this.isConfigured) {
      this.logger.warn(
        `Peach not configured — logging refund intent for ${paymentId} (${amountZarCents}c)`,
      );
      return { success: true, resultCode: 'MOCK_REFUND' };
    }
    // ⚠️ FORM-ENCODED FLAT DOTTED FIELDS — this is the classic (V1) refund
    // endpoint, not a V2/Bearer JSON endpoint. Posting nested JSON
    // {"authentication":{"entityId":…}} is answered 400
    // "authentication.entityId may not be null" (confirmed against the live
    // API on 2026-11-24 — the old body shape would have failed every refund).
    const params: Record<string, string> = {
      'authentication.entityId': this.entityId,
      amount: this.centsToDecimal(amountZarCents),
      currency: 'ZAR',
      id: paymentId,
      paymentType: 'RF',
    };
    params.signature = signParams(params, this.secret);
    const res = await fetch(`${this.refundHost}/v1/checkout/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    const json = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    // V1 refunds answer with FLAT dotted keys ("result.code"), unlike the
    // nested V2 status response. Read both; otherwise a successful refund is
    // classified as a failure and the money is reported as not returned.
    const code = this.resultField(json, 'code');
    const description = this.resultField(json, 'description');
    const ok = res.ok && classifyResultCode(code) !== 'rejected';
    if (!ok) {
      this.logger.warn(
        `Peach refund ${paymentId} failed (${res.status}, code ${code ?? '?'}): ${description ?? ''}`,
      );
    }
    return {
      success: ok,
      resultCode: code ?? String(res.status),
      message: description,
    };
  }

  // ─── Card API: capture / reverse a Checkout V2 pre-authorisation ───
  // The PA id is the transaction id returned by the Checkout status call
  // (stored on Transaction.gatewayPaymentId). CP/RV are synchronous and
  // irreversible, and Peach documents no idempotency key for them — callers
  // must persist their intent and must not blind-retry on a timeout.
  private async cardApiRequest(
    paId: string,
    fields: Record<string, string>,
  ): Promise<PeachCardResult> {
    if (!this.cardApiConfigured) {
      return {
        success: false,
        resultCode: 'PEACH_CARD_API_NOT_CONFIGURED',
        message:
          'PEACH_S2S_ENTITY_ID / PEACH_S2S_ACCESS_TOKEN are not configured.',
      };
    }
    const res = await fetch(
      `${this.cardHost}/v1/payments/${encodeURIComponent(paId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.s2sAccessToken}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          entityId: this.s2sEntityId,
          ...fields,
        }).toString(),
      },
    );
    const text = await res.text().catch(() => '');
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      /* non-JSON error body */
    }
    const code = this.resultField(json, 'code');
    const description = this.resultField(json, 'description');
    const message =
      description ??
      (typeof json.message === 'string' ? json.message : undefined);
    const success = res.ok && classifyResultCode(code) === 'success';
    if (!success) {
      this.logger.warn(
        `Peach Card API ${fields.paymentType} for ${paId} failed (${res.status}, code ${code ?? '?'}): ${message ?? ''}`,
      );
    }
    return {
      success,
      resultCode: code ?? String(res.status),
      message,
      id: typeof json.id === 'string' ? json.id : undefined,
      referencedId:
        typeof json.referencedId === 'string' ? json.referencedId : undefined,
      paymentType:
        typeof json.paymentType === 'string' ? json.paymentType : undefined,
    };
  }

  /**
   * Capture a pre-authorisation. `amountZarCents` is the ONE final amount to
   * capture: full buyer total for a single-item accept, or the sum of accepted
   * shares for a multi-item basket. Peach automatically releases the
   * uncaptured remainder; a second capture is not part of the supported flow.
   */
  async capturePreauth(
    paId: string,
    amountZarCents: number,
  ): Promise<PeachCardResult> {
    return this.cardApiRequest(paId, {
      paymentType: 'CP',
      amount: this.centsToDecimal(amountZarCents),
      currency: 'ZAR',
    });
  }

  /**
   * Reverse (void) an uncaptured pre-authorisation. Only a reversal of the
   * whole authorisation is supported. Callers pass the original full amount
   * (or omit the amount for a no-amount full reversal); a partial share amount
   * is rejected by Peach (800.100.174) and must never be sent.
   */
  async reversePreauth(
    paId: string,
    amountZarCents?: number,
  ): Promise<PeachCardResult> {
    const fields: Record<string, string> = { paymentType: 'RV' };
    if (amountZarCents !== undefined) {
      fields.amount = this.centsToDecimal(amountZarCents);
      fields.currency = 'ZAR';
    }
    return this.cardApiRequest(paId, fields);
  }

  /**
   * Recovery lookup after a lost/ambiguous CP or RV response. Queries the Card
   * API by the SAME merchant reference minted at Checkout create (Peach's
   * merchantTransactionId max is 16 chars, which mintMerchantRef respects).
   * Returns the successful transaction of the requested type, or null.
   *
   * `match` narrows a retry lookup to the one CP/RV for this pre-authorisation
   * and its expected amount (several historical records may share a merchant
   * reference). `excludeIds` remains available for legacy callers.
   *
   * Rate limit: Peach allows 2 queries per minute per transaction, so this is
   * only called on failure paths, never on the happy path.
   */
  async findSuccessfulCardTransaction(
    merchantReference: string,
    paymentType: 'CP' | 'RV',
    match: PeachCardRecoveryMatch = {},
  ): Promise<PeachCardTransactionSummary | null> {
    if (!this.cardApiConfigured || !merchantReference) return null;
    try {
      // Peach's reporting endpoint is directory-style: the trailing slash is
      // required (without it sandbox returns 404 and recovery silently misses).
      const url = new URL(`${this.cardHost}/v3/query/`);
      url.searchParams.set('entityId', this.s2sEntityId);
      url.searchParams.set('merchantTransactionId', merchantReference);
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.s2sAccessToken}` },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        records?: Record<string, unknown>[];
        payments?: Record<string, unknown>[];
      };
      const rows = json.records ?? json.payments ?? [];
      const excluded = new Set(match.excludeIds ?? []);
      for (const row of rows) {
        const type = typeof row.paymentType === 'string' ? row.paymentType : '';
        const result = row.result as { code?: string } | undefined;
        const id = typeof row.id === 'string' ? row.id : undefined;
        const rowAmountCents =
          row.amount !== undefined
            ? this.decimalToCents(row.amount as string | number)
            : undefined;
        const rowReferencedId =
          typeof row.referencedId === 'string' ? row.referencedId : undefined;
        if (
          type === paymentType &&
          classifyResultCode(result?.code) === 'success' &&
          id !== undefined &&
          !excluded.has(id) &&
          (match.amountCents === undefined ||
            rowAmountCents === match.amountCents) &&
          (match.referencedId === undefined ||
            rowReferencedId === match.referencedId)
        ) {
          return {
            id,
            referencedId: rowReferencedId,
            paymentType: type,
            resultCode: result?.code,
            amountCents: rowAmountCents,
          };
        }
      }
      return null;
    } catch (err) {
      this.logger.warn(
        `Peach Card API query for ${merchantReference} failed: ${(err as Error).message}`,
      );
      return null;
    }
  }

  // ─── Payout (seller disbursement to their bank) ───────────────────
  // POST /api/merchants/{merchantId}/payouts — real per-seller third-party
  // disbursement, batch-capable (payouts[] array), realtime-eft. Amounts in
  // INTEGER CENTS (min 1000 = R10 per Peach). Contract verified 2026-07-23
  // from Peach's OpenAPI reference.
  async createPayout(beneficiaries: PeachPayoutBeneficiary[]): Promise<{
    success: boolean;
    requestId?: string;
    results: {
      payoutId: string;
      status: string;
      code?: string;
      error?: string;
    }[];
    message?: string;
  }> {
    if (beneficiaries.length === 0) {
      return { success: true, results: [] };
    }
    if (!this.payoutsConfigured) {
      this.logger.warn(
        `Peach payouts not configured — logging payout intent for ${beneficiaries.length} beneficiary(ies), total ${beneficiaries.reduce((s, b) => s + b.amountCents, 0)}c`,
      );
      return {
        success: false,
        results: beneficiaries.map((b) => ({
          payoutId: b.payoutId,
          status: 'not_configured',
        })),
        message: 'payouts not configured',
      };
    }
    const res = await fetch(
      `${this.payoutsHost}/api/merchants/${encodeURIComponent(this.payoutMerchantId)}/payouts`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await this.getPayoutToken()}`,
        },
        body: JSON.stringify({
          payouts: beneficiaries.map((b) => ({
            payoutId: b.payoutId,
            bankName: b.bankName,
            accountNumber: b.bankAccountNumber,
            branchCode: b.branchCode,
            amount: Math.round(b.amountCents), // integer CENTS
            currency: 'ZAR',
            accountHolder: b.accountHolder.slice(0, 50),
            reference: b.reference.slice(0, 20),
            payoutMethod: 'realtime-eft',
            proofOfPayout: { to: [b.proofEmail] },
          })),
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      payoutRequestId?: string;
      payouts?: {
        payoutId?: string;
        status?: string;
        resultCode?: string;
        error?: { title?: string; message?: string; code?: string };
      }[];
      message?: string;
    };
    if (!res.ok) {
      this.logger.warn(
        `Peach createPayout ${res.status}: ${json.message ?? ''}`,
      );
      return {
        success: false,
        results: beneficiaries.map((b) => ({
          payoutId: b.payoutId,
          status: 'failed',
          code: String(res.status),
        })),
        message: json.message,
      };
    }
    const results = (json.payouts ?? []).map((p) => ({
      payoutId: p.payoutId ?? '',
      // Peach's own lifecycle enum: pending|processing|successful|failed|
      // cancelled|reversed — pending/processing/successful all mean ACCEPTED.
      status: p.status ?? classifyPayoutCode(p.resultCode),
      code: p.resultCode,
      error: p.error
        ? `${p.error.code ?? ''} ${p.error.message ?? ''}`.trim()
        : undefined,
    }));
    return { success: true, requestId: json.payoutRequestId, results };
  }

  /**
   * Query one payout's current state by OUR payout id. Used by the status
   * webhook handler and the reconciliation cron when a webhook is missed.
   *
   * ⚠️ THE PATH IS `/payouts/status?payoutId=…`, NOT `/payouts/{payoutId}`.
   * Peach has two lookups: `GET /payouts/{payoutRequestId}` (the BATCH request
   * id Peach returns from create) and `GET /payouts/status?payoutId=` (the
   * merchant-supplied id we mint with randomUUID and store on the attempt).
   * We only ever hold the latter. Calling the former with it 404s, which the
   * caller reads as "Peach has no record" — after 15 minutes that HOLDS the
   * payout and releases its seller-charge reservation. Verified against
   * developer.peachpayments.com/reference/querypayoutrequestbypayoutid,
   * 2026-11-20.
   *
   * The response is a payout REQUEST containing `payouts[]`; the entry we want
   * is the one whose payoutId matches. Be tolerant of a bare object too, so a
   * future shape change cannot silently turn into a 404-shaped null.
   */
  async getPayoutStatus(payoutId: string): Promise<{
    payoutId: string;
    status: string;
    resultCode?: string;
    error?: string;
  } | null> {
    if (!this.payoutsConfigured) return null;
    const res = await fetch(
      `${this.payoutsHost}/api/merchants/${encodeURIComponent(this.payoutMerchantId)}/payouts/status?payoutId=${encodeURIComponent(payoutId)}`,
      { headers: { Authorization: `Bearer ${await this.getPayoutToken()}` } },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Peach payout status ${res.status}: ${await res.text()}`);
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const list = Array.isArray(json.payouts)
      ? (json.payouts as Record<string, unknown>[])
      : Array.isArray(json)
        ? (json as Record<string, unknown>[])
        : [json];
    const match =
      list.find((p) => p?.payoutId === payoutId) ?? list[0] ?? {};
    const resultCode =
      typeof match.resultCode === 'string' ? match.resultCode : undefined;
    const errObj = match.error as
      | { code?: string; message?: string }
      | undefined;
    return {
      payoutId:
        typeof match.payoutId === 'string' ? match.payoutId : payoutId,
      status: String(match.status ?? classifyPayoutCode(resultCode)),
      resultCode,
      error: errObj
        ? `${errObj.code ?? ''} ${errObj.message ?? ''}`.trim()
        : undefined,
    };
  }

  // ─── Bank account verification (BANV / AVS) ───────────────────────
  // POST /api/merchants/{merchantId}/banv — verifies the account exists, is
  // open, and that the SA ID matches the account holder. Result arrives via
  // the banv webhook (or getBankVerificationResult). Runs 03:00–23:00 SAST.
  async verifyBankAccount(req: PeachBanvRequest): Promise<{
    bankVerificationId: string;
    status: string;
    resultCode?: string;
  } | null> {
    if (!this.payoutsConfigured) {
      this.logger.warn(
        'Peach BANV not configured — skipping bank verification',
      );
      return null;
    }
    const accountType = BANV_ACCOUNT_TYPE[req.accountType] ?? 'unknown';
    const res = await fetch(
      `${this.payoutsHost}/api/merchants/${encodeURIComponent(this.payoutMerchantId)}/banv`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await this.getPayoutToken()}`,
        },
        body: JSON.stringify({
          accountNumber: req.accountNumber,
          accountType,
          branchCode: req.branchCode,
          idNumber: req.idNumber,
          ...(req.initials ? { initials: req.initials.slice(0, 5) } : {}),
          ...(req.lastName ? { lastName: req.lastName.slice(0, 60) } : {}),
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      bankVerificationId?: string;
      status?: string;
      resultCode?: string;
      message?: string;
    };
    if (!res.ok || !json.bankVerificationId) {
      // Never log the request body here — it carries the ID number.
      throw new Error(
        `Peach BANV create ${res.status}: ${json.message ?? json.resultCode ?? ''}`,
      );
    }
    return {
      bankVerificationId: json.bankVerificationId,
      status: json.status ?? 'pending',
      resultCode: json.resultCode,
    };
  }

  /** GET /banv/{id}/status — per-field match flags + lifecycle status. */
  async getBankVerificationResult(
    bankVerificationId: string,
  ): Promise<({ status: string; resultCode?: string } & BanvMatches) | null> {
    if (!this.payoutsConfigured) return null;
    const res = await fetch(
      `${this.payoutsHost}/api/merchants/${encodeURIComponent(this.payoutMerchantId)}/banv/${encodeURIComponent(bankVerificationId)}/status`,
      { headers: { Authorization: `Bearer ${await this.getPayoutToken()}` } },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Peach BANV status ${res.status}: ${await res.text()}`);
    }
    const j = (await res.json()) as Record<string, unknown>;
    return {
      status: this.asString(j.status) ?? 'pending',
      resultCode: j.resultCode as string | undefined,
      accountNumber: j.accountNumber as BanvFlag,
      idNumber: j.idNumber as BanvFlag,
      initials: j.initials as BanvFlag,
      lastName: j.lastName as BanvFlag,
      accountOpen: j.accountOpen as BanvFlag,
      accountAcceptsCredits: j.accountAcceptsCredits as BanvFlag,
    };
  }

  /**
   * Available ZAR float in cents, or null when Peach cannot tell us.
   *
   * ⚠️ THIS IS THE PREFLIGHT FOR A PAYOUT RUN. The float is topped up from the
   * payments side (auto-reload); when it is short Peach answers
   * `2900.002.000 "Load more funds and try again or try a lower amount"` and
   * the payout is created only to fail. Live 2026-11-24 the one R100 payout did
   * exactly that. Reading the balance first lets the run say "float short by
   * R X" instead of burning an attempt.
   *
   * 404 means Peach has no last balance on file (no deposit ever allocated) —
   * treated as 0. Any other error is thrown so the caller can decide.
   */
  async getAvailableBalanceCents(): Promise<number | null> {
    if (!this.payoutsConfigured) return null;
    const res = await fetch(
      `${this.payoutsHost}/api/merchants/${encodeURIComponent(this.payoutMerchantId)}/balance`,
      {
        headers: {
          accept: 'application/json',
          Authorization: `Bearer ${await this.getPayoutToken()}`,
        },
      },
    );
    if (res.status === 404) return 0;
    if (!res.ok) {
      throw new Error(`Peach balance ${res.status}: ${await res.text()}`);
    }
    const j = (await res.json()) as {
      availableBalance?: unknown;
      balances?: Array<{
        payoutMethod?: string;
        currency?: string;
        availableBalance?: unknown;
      }>;
    };
    const topLevel = Number(j.availableBalance);
    if (Number.isFinite(topLevel)) return Math.max(0, Math.round(topLevel));
    const zar = (j.balances ?? []).find(
      (b) => b.payoutMethod === 'realtime-eft' && b.currency === 'ZAR',
    );
    const fromEntry = Number(zar?.availableBalance);
    return Number.isFinite(fromEntry) ? Math.max(0, Math.round(fromEntry)) : null;
  }

  /** 2900.002.xxx is Peach's float/funds family: transient, retry after top-up. */
  isFloatShortageCode(code: string | null | undefined): boolean {
    return typeof code === 'string' && /^2900\.002\./.test(code);
  }

  /**
   * Normalise the BANV webhook body.
   *
   * ⚠️ DO NOT ASSUME THE DOCUMENTED SHAPE ARRIVES. The Payouts docs document a
   * flat JSON body (`bankVerificationId`, `status`, per-field match flags), but
   * on 2026-11-24 every live delivery landed in a shape where a top-level read
   * found no `bankVerificationId` — the webhook could never resolve a
   * verification and only the 10-minute `reconcilePeachBanv` sweep saved it.
   * Accept, in order:
   *   • the documented flat object,
   *   • a whole JSON payload delivered as ONE form-urlencoded field (real
   *     Payouts webhooks are form-encoded, so a JSON body parsed as urlencoded
   *     lands as a single `{...}` key),
   *   • `payload` / `data` / `body` / `result` wrappers, one level per recursion.
   * An unrecognised shape returns no id; the caller then falls back to the sweep.
   */
  parseBanvWebhook(body: Record<string, unknown>): {
    bankVerificationId?: string;
    status: string;
    resultCode?: string;
    matches: BanvMatches;
  } {
    const flat = this.unwrapBanvBody(body);
    return {
      bankVerificationId: flat.bankVerificationId as string | undefined,
      status: this.asString(flat.status) ?? 'pending',
      resultCode: flat.resultCode as string | undefined,
      matches: {
        accountNumber: flat.accountNumber as BanvFlag,
        idNumber: flat.idNumber as BanvFlag,
        initials: flat.initials as BanvFlag,
        lastName: flat.lastName as BanvFlag,
        accountOpen: flat.accountOpen as BanvFlag,
        accountAcceptsCredits: flat.accountAcceptsCredits as BanvFlag,
      },
    };
  }

  /** Find the BANV object inside whatever wrapper Peach actually delivered. */
  private unwrapBanvBody(
    body: Record<string, unknown>,
    depth = 0,
  ): Record<string, unknown> {
    if (!body || typeof body !== 'object' || depth > 3) return {};
    const id = body.bankVerificationId;
    if (typeof id === 'string' && id.length > 0) return body;
    // JSON payload parsed as form-urlencoded: one key IS the JSON document.
    for (const key of Object.keys(body)) {
      if (!key.trim().startsWith('{')) continue;
      try {
        const parsed = JSON.parse(key) as Record<string, unknown>;
        const inner = this.unwrapBanvBody(parsed, depth + 1);
        if (Object.keys(inner).length > 0) return inner;
      } catch {
        // not JSON — keep looking
      }
    }
    for (const wrapper of ['payload', 'data', 'body', 'result']) {
      const value = body[wrapper];
      if (value && typeof value === 'object') {
        const inner = this.unwrapBanvBody(
          value as Record<string, unknown>,
          depth + 1,
        );
        if (Object.keys(inner).length > 0) return inner;
      } else if (typeof value === 'string' && value.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(value) as Record<string, unknown>;
          const inner = this.unwrapBanvBody(parsed, depth + 1);
          if (Object.keys(inner).length > 0) return inner;
        } catch {
          // not JSON
        }
      }
    }
    return {};
  }

  // ─── Webhook verification ─────────────────────────────────────────
  // Two mechanisms per Peach: the newer webhook system signs via headers
  // (x-webhook-signature over `${ts}.${id}.${url}.${rawBody}`); the classic
  // result/webhook carries a `signature` FIELD in the body. Prefer the
  // header method when present, else the field method. Fail-closed in prod.
  verifyWebhookSignature(
    rawBody: string,
    parsedBody: Record<string, unknown>,
    headers: { id?: string; timestamp?: string; signature?: string },
    url: string,
    secretOverride?: string,
  ): boolean {
    const headerSecrets = [
      ...new Set(
        [secretOverride, this.webhookSecret, this.secret].filter(
          (s): s is string => !!s,
        ),
      ),
    ];
    const fieldSecrets = [
      ...new Set(
        [secretOverride, this.secret, this.webhookSecret].filter(
          (s): s is string => !!s,
        ),
      ),
    ];
    if (headerSecrets.length === 0 && fieldSecrets.length === 0) {
      if (this.live || process.env.NODE_ENV === 'production') {
        this.logger.error(
          'PEACH webhook secret unset — rejecting webhook (fail-closed)',
        );
        return false;
      }
      this.logger.warn(
        'PEACH webhook secret unset — accepting webhook (dev only)',
      );
      return true;
    }
    if (headers.signature && headers.id && headers.timestamp) {
      return verifyWebhookHeaderSignature(rawBody, headers, url, headerSecrets);
    }
    if (parsedBody.signature) {
      return fieldSecrets.some((secret) =>
        verifyFieldSignature(parsedBody, secret),
      );
    }
    this.logger.warn('Peach webhook: no signature present — rejecting');
    return false;
  }

  /** Payouts and BANV webhooks are configured under the Payouts product and
   *  can use a different signing secret from Checkout. */
  verifyPayoutWebhookSignature(
    rawBody: string,
    parsedBody: Record<string, unknown>,
    headers: { id?: string; timestamp?: string; signature?: string },
    url: string,
  ): boolean {
    return this.verifyWebhookSignature(
      rawBody,
      parsedBody,
      headers,
      url,
      this.payoutWebhookSecret,
    );
  }

  // Normalise a webhook / shopperResultUrl POST body to the fields the
  // handler needs. Peach checkout webhooks arrive form-urlencoded (nested
  // keys as `result.code`); Payment-Links arrive as JSON (nested objects).
  parseWebhookEvent(body: Record<string, unknown>): {
    checkoutId?: string;
    paymentId?: string;
    merchantReference?: string;
    resultCode?: string;
    bucket: 'success' | 'pending' | 'rejected';
    paymentType?: string;
    amountCents?: number;
  } {
    const flat = (k: string): string | undefined => {
      // form-urlencoded dotted key OR nested object
      if (body[k] !== undefined) return this.asString(body[k]);
      const [head, tail] = k.split('.');
      const obj = body[head];
      if (obj && typeof obj === 'object') {
        const v = (obj as Record<string, unknown>)[tail];
        return v === undefined ? undefined : this.asString(v);
      }
      return undefined;
    };
    const resultCode = flat('result.code');
    return {
      checkoutId: flat('checkoutId'),
      paymentId: flat('id'),
      merchantReference: flat('merchantTransactionId'),
      resultCode,
      bucket: classifyResultCode(resultCode),
      paymentType: flat('paymentType'),
      amountCents:
        flat('amount') !== undefined
          ? this.decimalToCents(flat('amount'))
          : undefined,
    };
  }

  // Payout status webhook: { payoutId, status, resultCode, lastUpdated } —
  // status is Peach's lifecycle enum, passed through verbatim.
  parsePayoutWebhook(body: Record<string, unknown>): {
    payoutId?: string;
    status: string;
    code?: string;
    error?: string;
  } {
    const code =
      (body.resultCode as string | undefined) ??
      (body.result as { code?: string } | undefined)?.code;
    const err = body.error as
      | { title?: string; message?: string; code?: string }
      | undefined;
    return {
      payoutId: body.payoutId as string | undefined,
      status: this.asString(body.status) ?? classifyPayoutCode(code),
      code,
      error: err
        ? `${err.code ?? ''} ${err.title ?? ''} ${err.message ?? ''}`.trim()
        : undefined,
    };
  }
}
