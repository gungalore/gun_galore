// SINGLE SOURCE OF TRUTH (data) for the buyer/seller account menu.
//
// This module has NO 'use client' directive on purpose: it holds plain data
// (ACCOUNT_GROUPS) + purely-presentational icon components, so it can be
// imported by BOTH Server Components (e.g. the server-rendered /account hub)
// and Client Components (the nav dropdown, mobile drawer, PWA More-sheet via
// <AccountMenuList/> in account-menu.tsx).
//
// Why the split exists: a Server Component that imports a *value* (like the
// ACCOUNT_GROUPS array) from a 'use client' module receives a client-reference
// PROXY instead of the real array, so `ACCOUNT_GROUPS.map(...)` throws
// "map is not a function" at render time. Keeping the data here — out of the
// 'use client' boundary — is what lets the server hub render it.

import type { FC, ReactNode } from 'react';

export type IconC = FC;

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

// ── Icons (24×24, currentColor stroke — inherit row colour) ──────────
const ShieldDocIcon: IconC = () => (
  <Svg>
    <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
    <path d="M9 11h6M9 14h4" />
  </Svg>
);

const DocIcon: IconC = () => (
  <Svg>
    <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </Svg>
);

const OrdersIcon: IconC = () => (
  <Svg>
    <path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2L12 3z" />
    <path d="M12 12l8-4.2M12 12v9M12 12L4 7.2" />
  </Svg>
);
const TagIcon: IconC = () => (
  <Svg>
    <path d="M4 4h7l9 9-7 7-9-9V4z" />
    <circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
  </Svg>
);
const GavelIcon: IconC = () => (
  <Svg>
    <path d="M14 4l6 6m-3-3l-7 7m-4-4l5 5m-5-5l-3 3 4 4 3-3m9-13l3 3" />
    <path d="M4 20h12" />
  </Svg>
);
const HeartIcon: IconC = () => (
  <Svg>
    <path d="M12 21C7 17 4 13.5 4 10a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 3.5-3 7-8 11z" />
  </Svg>
);
const SearchAlertIcon: IconC = () => (
  <Svg>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4.35-4.35" />
  </Svg>
);
const StoreIcon: IconC = () => (
  <Svg>
    <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9" />
    <path d="M3 10l2-5h14l2 5z" />
    <path d="M3 10h18" />
  </Svg>
);
const ReceiptIcon: IconC = () => (
  <Svg>
    <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" />
    <path d="M9 8h6M9 12h6" />
  </Svg>
);
const InboxIcon: IconC = () => (
  <Svg>
    <path d="M4 13l2.5-8h11L20 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-6z" />
    <path d="M4 13h5l1 2h4l1-2h5" />
  </Svg>
);
const DashboardIcon: IconC = () => (
  <Svg>
    <path d="M4 4h7v9H4zM4 15h7v5H4zM13 4h7v5h-7zM13 11h7v9h-7z" />
  </Svg>
);
const UserIcon: IconC = () => (
  <Svg>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
  </Svg>
);
const SettingsIcon: IconC = () => (
  <Svg>
    <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h13M20 17h0" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="18.5" cy="17" r="2" />
  </Svg>
);
const BellIcon: IconC = () => (
  <Svg>
    <path d="M6 9a6 6 0 0 1 12 0v5l1.5 2.5h-15L6 14V9z" />
    <path d="M10 19a2 2 0 0 0 4 0" />
  </Svg>
);
export const LogoutIcon: IconC = () => (
  <Svg>
    <path d="M15 12H4M11 8l-4 4 4 4M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
  </Svg>
);
const WalletIcon: IconC = () => (
  <Svg>
    <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    <path d="M16 12h5M3 9h18" />
  </Svg>
);
const TruckIcon: IconC = () => (
  <Svg>
    <path d="M3 6h11v9H3zM14 9h4l3 3v3h-7z" />
    <circle cx="7" cy="18" r="1.6" />
    <circle cx="17" cy="18" r="1.6" />
  </Svg>
);
const HelpIcon: IconC = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.6c0 1.6-2.4 2.1-2.4 3.4" />
    <circle cx="12" cy="17" r="0.6" fill="currentColor" stroke="none" />
  </Svg>
);
const FlagIcon: IconC = () => (
  <Svg>
    <path d="M5 21V4" />
    <path d="M5 5h11l-2 3 2 3H5" />
  </Svg>
);
const FaqIcon: IconC = () => (
  <Svg>
    <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4V5z" />
  </Svg>
);
const BookIcon: IconC = () => (
  <Svg>
    <path d="M12 6a4 4 0 0 0-4-3H4v15h5a3 3 0 0 1 3 2 3 3 0 0 1 3-2h5V3h-4a4 4 0 0 0-4 3z" />
    <path d="M12 6v14" />
  </Svg>
);
const BugIcon: IconC = () => (
  <Svg>
    <path d="M9 8a3 3 0 0 1 6 0" />
    <rect x="8" y="8" width="8" height="9" rx="4" />
    <path d="M12 8v9M8 11H4M8 15l-3 2M16 11h4M16 15l3 2M8 11l-3-2M16 11l3-2" />
  </Svg>
);

const CartridgeIcon: IconC = () => (
  <Svg>
    <path d="M12 2.5c1.6 1.5 2.4 3.1 2.4 5v1.6H9.6V7.5c0-1.9.8-3.5 2.4-5z" />
    <path d="M9.6 9.1h4.8V19H9.6z" />
    <path d="M9 19h6" />
  </Svg>
);

// The SAPS Application Tracker. A magnifier over a document, NOT a shield or a
// cartridge: this screen does not hold paperwork and does not load rounds, it
// asks somebody else a question and shows you the answer — which is the one
// thing that distinguishes it from its three neighbours in the group.
const TrackerIcon: IconC = () => (
  <Svg>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4" />
    <path d="M14 3v5h5M4 20l3.5-3.5" />
    <circle cx="16.5" cy="15.5" r="4" />
  </Svg>
);

// ── Structure ────────────────────────────────────────────────────────
export type AccountMenuKey =
  | 'inbox'
  | 'notifications'
  | 'messages'
  | 'buying'
  | 'orders'
  | 'offersMade'
  | 'bids'
  | 'wishlist'
  | 'savedSearches'
  | 'shipping'
  | 'armory'
  | 'paperWorkVault'
  | 'motivationWriter'
  | 'reloadingTool'
  | 'applicationTracker'
  | 'selling'
  | 'listings'
  | 'sales'
  | 'earnings'
  | 'offersReceived'
  | 'account'
  | 'dashboard'
  | 'profile'
  | 'startPage'
  | 'settings'
  | 'community'
  | 'communityFeed'
  | 'feedPreferences'
  | 'help'
  | 'supportTickets'
  | 'complaints'
  | 'faq'
  | 'howSellingWorks'
  | 'reportBug';

export interface AccountMenuItem {
  href: string;
  labelKey: AccountMenuKey;
  Icon: IconC;
}
export interface AccountMenuGroup {
  titleKey: AccountMenuKey;
  items: AccountMenuItem[];
}

// Community feed — a members-only social space (join gate for signed-out).
const CommunityIcon: IconC = () => (
  <Svg>
    <path d="M4 19v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1" />
    <circle cx="10" cy="8" r="3" />
    <path d="M17.5 11a3 3 0 0 0 0-6M20 19v-1a4 4 0 0 0-3-3.9" />
  </Svg>
);

export const ACCOUNT_GROUPS: AccountMenuGroup[] = [
  {
    // The two surfaces that carry something waiting for the member. They sit
    // above every browsing destination so the inbox is never below the fold.
    titleKey: 'inbox',
    items: [
      { href: '/notifications', labelKey: 'notifications', Icon: BellIcon },
      { href: '/messages', labelKey: 'messages', Icon: InboxIcon },
    ],
  },
  {
    titleKey: 'buying',
    items: [
      { href: '/my/orders', labelKey: 'orders', Icon: OrdersIcon },
      { href: '/my/offers', labelKey: 'offersMade', Icon: TagIcon },
      { href: '/my/bids', labelKey: 'bids', Icon: GavelIcon },
      // Swaps live under Buying (both parties "shop" the other's item).
      { href: '/wishlist', labelKey: 'wishlist', Icon: HeartIcon },
      { href: '/saved-searches', labelKey: 'savedSearches', Icon: SearchAlertIcon },
    ],
  },
  {
    // Spans both directions — incoming (bought) + outgoing (sold) shipments
    // and firearm hand-off — so it sits between Buying and Selling.
    titleKey: 'shipping',
    items: [
      { href: '/shipping', labelKey: 'shipping', Icon: TruckIcon },
    ],
  },
  {
    // Neither buying nor selling: the member's own compliance paperwork.
    // The motivation writer lived only at a direct URL until now — it belongs
    // beside the vault that feeds it.
    // ⚠️ TWO CENTRES, AND THE OPERATOR NAMED BOTH (2026-08-22): "so we will
    // have Document Centre and Motivation Centre".
    //
    // The rename is real work, not decoration. A module whose first section is
    // firearm licences and whose second is a photograph of somebody's gun safe
    // stopped being a licence tracker the day it absorbed the application
    // paperwork — and nobody looking for their ID copy would think to open
    // something called the Licence Centre.
    //
    // ⚠️ MEMBER-FACING ONLY. The backend prefix, the module directory and the
    // scan hand-off's `dest` string all stay `licence-centre`: a phone
    // mid-hand-off is holding a token minted against that path, and renaming
    // it would strand whoever is standing at their desk right now.
    // ⚠️ LOAD LAB SITS HERE, WITH THE TWO CENTRES (operator, 2026-08-27:
    // "load lab needs to sit with License and Motivation Centre"). It briefly
    // had its own "Tools" group on the reasoning that reloading data is not
    // paperwork — true, but a group of one reads as an oversight, and the
    // design pack's Account board puts all three together under LICENCE
    // SERVICES. Three items, one group.
    //
    // ⚠️ RENAMED 2026-09-13: group title 'Licences' -> 'Armory', and its three
    // labels to 'Paper Work Vault' / 'Motivation Writer' / 'Reloading Tool'.
    // Hrefs and icons are unchanged — this is copy only. The group is now also
    // what renders as the Armory tile on the landing page, via findAccountItem
    // below.
    titleKey: 'armory',
    items: [
      { href: '/documents', labelKey: 'paperWorkVault', Icon: ShieldDocIcon },
      { href: '/licence-centre/applications', labelKey: 'motivationWriter', Icon: DocIcon },
      { href: '/bench', labelKey: 'reloadingTool', Icon: CartridgeIcon },
      // ⚠️ LAST, AND THE ORDER IS THE POINT. The three above are things we do
      // FOR the member; this one reports on what SAPS is doing with the
      // application those three produced, so it reads after them. It is also
      // not a substitute for the DFO — see the empty state's copy — and
      // nothing here may imply SAPS affiliation.
      { href: '/licence-centre/tracking', labelKey: 'applicationTracker', Icon: TrackerIcon },
    ],
  },
  {
    titleKey: 'selling',
    items: [
      { href: '/my/listings', labelKey: 'listings', Icon: StoreIcon },
      { href: '/my/sales', labelKey: 'sales', Icon: ReceiptIcon },
      { href: '/my/earnings', labelKey: 'earnings', Icon: WalletIcon },
      { href: '/offers/received', labelKey: 'offersReceived', Icon: InboxIcon },
    ],
  },
  {
    titleKey: 'account',
    items: [
      { href: '/dashboard', labelKey: 'dashboard', Icon: DashboardIcon },
      { href: '/profile', labelKey: 'profile', Icon: UserIcon },
      // Straight to the card that decides which surface "/" opens on. It lives
      // on /account next to the Theme control (operator, 2026-12-02), so this
      // is an anchor, not a separate page.
      { href: '/account#start-page', labelKey: 'startPage', Icon: SettingsIcon },
      { href: '/settings', labelKey: 'settings', Icon: SettingsIcon },
    ],
  },
  {
    titleKey: 'community',
    items: [
      { href: '/community', labelKey: 'communityFeed', Icon: CommunityIcon },
      { href: '/community/settings', labelKey: 'feedPreferences', Icon: SettingsIcon },
    ],
  },
  // Shared with the /account hub (which used to hard-code its own copy —
  // the exact drift the single-source file exists to prevent).
  {
    titleKey: 'help',
    items: [
      { href: '/support', labelKey: 'supportTickets', Icon: HelpIcon },
      // The member's own dispute cases. It is a distinct surface from
      // Support (a formal case with a CO reference that can hold a payout),
      // and complaint_status_changed notifications deep-link here — without
      // a menu row they had no badge and no route in.
      //
      // ⚠️ POINTS AT /account/complaints, NOT /complaints. `/complaints` is
      // the public complaints PROCEDURE page and lists no cases, so the menu
      // row used to land a member who had just been told "your case moved" on
      // a policy document with no way to see the case. The procedure page is
      // still one click away from the history page's intro line.
      { href: '/account/complaints', labelKey: 'complaints', Icon: FlagIcon },
      { href: '/faq', labelKey: 'faq', Icon: FaqIcon },
      { href: '/how-selling-works', labelKey: 'howSellingWorks', Icon: BookIcon },
      { href: '/report-a-bug', labelKey: 'reportBug', Icon: BugIcon },
    ],
  },
];

// The single lookup by href, used by both the /account hub and the landing
// page's Armory panel. Moved here (from app/account/page.tsx) 2026-09-13 so
// a second surface reading ACCOUNT_GROUPS never has to grow its own
// hardcoded label/icon/href list — the exact drift ACCOUNT_GROUPS exists to
// prevent.
export function findAccountItem(href: string): AccountMenuItem | null {
  for (const group of ACCOUNT_GROUPS) {
    const item = group.items.find((i) => i.href === href);
    if (item) return item;
  }
  return null;
}
