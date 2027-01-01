// Seeded Help-Centre entries.
// Was the Ask GG knowledge base; the assistant was removed 2026-08-26 and the
// entries that described it, and the subscription that sold access to it,
// went with it. The content is retained as the site help corpus.
// SINGLE SOURCE OF TRUTH for platform Q&A copy — edit here and rerun
// `npm run seed:help` (idempotent upsert on sourceKey). Authored from the
// live site copy (FAQ, how-selling-works, legal pages, fee calculator).
//
// The support address is interpolated from SUPPORT_EMAIL rather than typed
// out: these strings become HelpCentre ROWS, so a stale address survives in
// the database long after the source is fixed. Re-run the seed after the
// domain cutover to refresh them.

import { SUPPORT_EMAIL } from '../../src/common/brand';

export interface HelpCentreSeedEntry {
  /** Stable unique key, kebab-case, prefixed by area: e.g. 'fees-commission-bands' */
  sourceKey: string;
  title: string; // short, user-facing ("What commission does All Outdoor charge?")
  question: string; // the question as a user would ask it
  answer: string; // the verified answer, plain text / light markdown, ≤900 chars
  tags: string[]; // 2-5 lowercase tags
}

export const HELP_CENTRE_ENTRIES: HelpCentreSeedEntry[] = [
  // ── Fees & payments ────────────────────────────────────────────────
  {
    sourceKey: 'fees-commission-bands',
    title: 'What Platform Fee applies to a Marketplace sale?',
    question: 'How is the buyer’s Platform Fee worked out?',
    answer:
      'On a Marketplace sale the buyer pays the Platform Fee and you receive your full asking price. The rate follows the listing’s top-level category; every subcategory uses its parent’s rate. 7% — Firearms, Air Rifles, Gun Smithing & Parts, Optics, Reloading Equipment, Overlanding & 4x4, Archery & Bowhunting. 8% — Camping & Outdoor, Fishing, Hunting, Knives, Self Defence, Military Collectibles, South African Border War Collection, Replicas, Reproductions & Display Props. 9% — Cleaning Equipment, Reloading Components, Shooting Accessories, Paintball, Outdoor Clothing & Footwear. The value-weighted rate applies to items plus delivery up to R75,000; the excess is 7%. One R10 minimum applies per order. Auctions stay flat 10%, split 5% buyer / 5% seller. See [Fees](/fees).',
    tags: ['fees', 'platform fee', 'selling'],
  },
  {
    sourceKey: 'fees-minimum-commission',
    title: 'Is there a minimum Platform Fee?',
    question: 'Does the R10 minimum apply per item?',
    answer:
      'Yes — R10 is the minimum Platform Fee for a Marketplace order, not per item. The category-weighted rate is applied to the items plus delivery up to R75,000, with 7% on the excess; if the result comes to less than R10, the fee is R10. The floor is charged once to the whole order, so adding another item does not add another R10, and it can never exceed the amount charged. On an auction the buyer still pays 5% (minimum R10) and the seller pays 5% of the hammer. Checkout shows the exact amount before you pay.',
    tags: ['fees', 'platform fee', 'minimum'],
  },
  {
    sourceKey: 'fees-top-seller-discount',
    title: 'Does Top Seller reduce my fees?',
    question: 'Do Top Sellers pay less in fees?',
    answer:
      'No. Top Seller is a trust badge earned through completed sales and strong ratings; it does not reduce any fee. On a Marketplace sale the seller receives the full asking price and the buyer pays the Platform Fee; on an auction the flat 10% is split 5% buyer / 5% seller. The same fee rules apply to every seller.',
    tags: ['fees', 'platform fee', 'top seller'],
  },
  {
    sourceKey: 'fees-buyer-protection-fee',
    title: 'What is the Platform Fee?',
    question: 'Why is there a Platform Fee added at checkout?',
    answer:
      'Every Marketplace order carries one buyer-paid Platform Fee, shown at checkout before you pay. Rates follow the listing’s top-level category: 7% for higher-ticket equipment such as firearms, optics and overlanding gear; 8% for core ranges such as camping, fishing and hunting; 9% for accessories, consumables and clothing. See the full rate card on [Fees](/fees). A mixed basket uses an item-value-weighted rate. The blended rate applies to items plus delivery up to R75,000; the excess is 7%; the R10 minimum applies once per order. It replaced the old Buyer Protection Fee and funds secure payment handling, seller verification and the non-delivery guarantee: the seller is paid only after you confirm delivery, and if the item is never delivered we refund you in full — including delivery and the Platform Fee. Auctions keep their 5% buyer / 5% seller split.',
    tags: ['fees', 'payments', 'checkout'],
  },
  {
    sourceKey: 'fees-buyer-costs',
    title: 'What does it cost to buy?',
    question: 'Are there fees for buyers on All Outdoor?',
    answer:
      'Browsing and bidding are free. When you buy, your total is the item price — or the accepted offer price × accepted quantity — plus a live delivery quote and one Platform Fee. Marketplace rates are 7–9% by top-level category. In a mixed basket the rate is weighted by each item’s value, so a 9% clothing item does not raise the rate on a 7% firearm. The blended rate applies to items plus delivery up to R75,000; the excess is 7%, with a single R10 minimum per order. Every line is itemised at checkout before you pay — no hidden charges.',
    tags: ['fees', 'buying', 'checkout'],
  },
  {
    sourceKey: 'cart-accepted-offers',
    title: 'Can I add an accepted offer to my cart?',
    question: 'Can an accepted Make-an-Offer purchase share a basket or payment?',
    answer:
      'Yes — an accepted offer on a Marketplace (BUY_NOW) listing can be added to your cart and share one order and one Platform Fee with ordinary Marketplace items and other accepted BUY_NOW offers. Its line uses the agreed price — the offer you made, or a counter you accepted — multiplied by the quantity accepted, not the listing price. The seller receives that agreed price in full. The original offer expiry still applies: the whole basket must be paid before the earliest accepted-offer deadline. Accepted offers on auctions stay standalone and must be paid separately; they cannot go in a basket.',
    tags: ['offers', 'cart', 'buying', 'platform fee'],
  },
  {
    sourceKey: 'fees-how-to-pay',
    title: 'How can I pay?',
    question: 'What payment methods does All Outdoor accept?',
    answer:
      'The available method is shown at checkout — pay by bank or card through our secure payment provider. Your payment is held by All Outdoor and only released to the seller after delivery is confirmed (or, for a firearm, after the dealer transfer is verified).',
    tags: ['payments', 'eft', 'checkout'],
  },

  // ── Selling modes ──────────────────────────────────────────────────
  {
    sourceKey: 'sell-ways-to-sell',
    title: 'What are the ways to sell on All Outdoor?',
    question: 'Which selling formats can I choose?',
    answer:
      "Three: Marketplace — one fixed price, the fastest way to sell; Auction — you set a reserve, the opening bid is set 30% below it automatically, and the highest bid at the deadline wins; and Take a Shot — buyers name their price and you accept, decline or counter. Whichever you pick, listings are checked before going live and the buyer's payment is held until delivery is confirmed. Full guide: [How selling works](/how-selling-works).",
    tags: ['selling', 'auction', 'marketplace', 'offers'],
  },
  {
    sourceKey: 'sell-marketplace-buy-now',
    title: 'How does Marketplace work?',
    question: 'How does a fixed-price listing work?',
    answer:
      'You set one price; the buyer taps Buy and pays — no waiting, no negotiation. The buyer pays the Platform Fee on top, so your asking price is what you receive in full; nothing is deducted for commission. Payment is held by All Outdoor until the buyer confirms delivery, then released to you. Selling several identical units? Set a quantity when you list and the listing stays live until every unit is sold.',
    tags: ['selling', 'marketplace', 'fixed price'],
  },
  {
    sourceKey: 'sell-auction-how',
    title: 'How do auctions work?',
    question: 'How do I run an auction on All Outdoor?',
    answer:
      'You set a reserve — the minimum your item sells for — and the opening bid is set for you automatically at 30% below it. Buyers then bid up from there, and the highest bid when time runs out wins; if bidding never reaches your reserve, the auction ends without a sale. Your reserve also decides how long the auction may run: 3 days needs a reserve of at least R2,500, 5 days R5,000, 7 days R7,500 and 14 days R10,000 — and a larger reserve may choose any shorter length. Bidding is free; the winner pays and the money is held until they confirm delivery. Bids in the final 2 minutes extend the end time, so snipers cannot steal it at the last second.',
    tags: ['selling', 'auction', 'reserve'],
  },
  {
    sourceKey: 'sell-auction-anti-snipe',
    title: 'What stops last-second auction sniping?',
    question: 'What happens if someone bids in the final seconds of an auction?',
    answer:
      'Any bid placed in the final 2 minutes of an auction extends the end time by 2 minutes. That repeats for every late bid, so the auction only closes once bidding has genuinely gone quiet — nobody wins purely by sneaking a bid in at the last second, and every bidder gets a fair chance to respond.',
    tags: ['auction', 'sniping', 'bidding'],
  },
  {
    sourceKey: 'sell-take-a-shot',
    title: 'How does Take a Shot work?',
    question: 'What is a Take a Shot listing?',
    answer:
      "Take a Shot lets buyers name their price. A buyer sends you an offer; you can accept, decline, or counter once. You can also set an optional hidden auto-accept price — any offer at or above it closes the sale instantly. It suits items that are hard to price or where negotiation works better than a fixed price. As with every sale, payment is held until delivery is confirmed before it reaches you.",
    tags: ['selling', 'take a shot', 'offers'],
  },
  {
    sourceKey: 'sell-listing-review',
    title: 'Why is my listing not live yet?',
    question: 'Do listings get reviewed before they appear?',
    answer:
      "Every listing is checked before it goes live — that keeps prohibited items off the platform and protects buyers. Most listings clear quickly. Firearm listings also go through licence and serial verification, and a new seller's first few firearm listings receive a manual review. You are notified the moment it goes live, or if something needs fixing first.",
    tags: ['selling', 'listings', 'moderation'],
  },
  {
    sourceKey: 'sell-multiple-units',
    title: 'Can I sell more than one of the same item?',
    question: 'How do I list several identical units?',
    answer:
      'Yes — on a Marketplace listing, set a quantity when you list. The listing stays live until every unit is sold and stock counts down automatically with each order. Firearms are always one per listing, because each firearm carries its own serial number and licence details. Auctions and Take a Shot are single-item formats.',
    tags: ['selling', 'inventory', 'quantity'],
  },

  // ── Buying & funds-held lifecycle ──────────────────────────────────
  {
    sourceKey: 'buy-payment-protection',
    title: 'How does payment protection work?',
    question: 'Is my money safe when I buy on All Outdoor?',
    answer:
      'When you pay, the seller is not paid yet: ALL Outdoor collects the payment and the seller is paid only once you confirm you have received the item (or, for a firearm, once the dealer transfer is verified). If the item is never delivered — the seller never dispatches or hands it over, or the courier records no delivery — we refund you in full, including delivery and the Platform Fee. That protection covers non-delivery only; condition, description and change of mind are between you and the seller. Full detail: [Refund & Dispute Policy](/refund-policy).',
    tags: ['buying', 'payment held', 'protection'],
  },
  {
    sourceKey: 'buy-confirm-delivery',
    title: "What does 'Confirm delivery' do?",
    question: 'Should I confirm delivery as soon as my parcel arrives?',
    answer:
      "Check the item first, then confirm. Confirming tells us the item has been received and releases the seller's payout; the order is complete. If the item has not arrived — the seller never dispatched it, never handed it over, or the courier records no delivery — do not confirm. Report it from the order page instead. Condition, description or damage issues are between you and the seller: message the seller from the order page and, if you want it recorded, lodge a complaint — we record it and pass it to the seller, but it is not a refund route.",
    tags: ['buying', 'delivery', 'confirm'],
  },
  {
    sourceKey: 'buy-raise-dispute',
    title: 'How do I raise a dispute?',
    question: 'My item never arrived — what do I do?',
    answer:
      'If the item has not arrived, open the transaction on [My orders](/my/orders) and report it from the order page before you confirm delivery. This route is for non-delivery only: the seller never dispatched the item, never handed it over, or the courier records no delivery. Our team checks the record and, where the item was never delivered, refunds you in full — item, delivery and the Platform Fee. If the item arrived but is not as described, damaged or not what you expected, message the seller from the order page and, if you want it recorded, lodge a complaint.',
    tags: ['disputes', 'buying', 'refunds'],
  },
  {
    sourceKey: 'buy-dispute-outcomes',
    title: 'How is a dispute resolved?',
    question: 'What happens after I report a non-delivery?',
    answer:
      "A non-delivery report has two outcomes. Where the seller never dispatched or handed over the item, or the courier records no delivery, you are refunded in full — item, delivery and the Platform Fee. Where the courier record or hand-over confirmation shows delivery, the sale completes and the seller is paid. Either way you are told the reason. A condition complaint is separate: we record it, pass it to the seller and can act against a seller who misdescribes an item, but we do not refund it and we do not hold the seller's payout for it.",
    tags: ['disputes', 'refunds', 'buying'],
  },
  {
    sourceKey: 'buy-refund-timing',
    title: 'How long does a refund take?',
    question: 'When will I get my money back after a refund?',
    answer:
      'Once a refund is approved you are repaid in full, typically within 3–7 business days. On the EFT rail, refunds are paid to your bank account through our daily payment run, so make sure your banking details are saved on your profile — we prompt you if they are missing. Automatic refunds (for example when a seller never dispatches) are triggered by the system without you needing to do anything.',
    tags: ['refunds', 'payments', 'buying'],
  },
  {
    sourceKey: 'buy-not-refundable',
    title: 'What is not refundable?',
    question: 'Is anything not refundable?',
    answer:
      "We refund only an item that is not delivered. Condition, 'not as described', damage after delivery, fit, a change of mind and location or travel are not refund grounds — they are between you and the seller: message the seller from the order page and, if you want it recorded, lodge a complaint. On a buyer-requested cancellation before dispatch, a 4% handling fee is retained and delivery is not refundable once a waybill is booked. Where the seller is at fault or the item is never delivered, the refund is full, including delivery and the Platform Fee.",
    tags: ['refunds', 'condition', 'cancellation'],
  },

  // ── Shipping & delivery ────────────────────────────────────────────
  {
    sourceKey: 'ship-courier-options',
    title: 'How are items delivered?',
    question: 'Which couriers does All Outdoor use?',
    answer:
      'Non-firearm gear ships through Bob Go, our courier partner — choose door-to-door delivery or collect from one of the nearest Pargo pickup points to your address, with live rate quotes at checkout and tracking on your order page. Either way the courier collects the parcel straight from the seller. Sellers can also offer in-person collection. Firearms are never couriered to a buyer: they always route through a SAPS-licensed dealer instead.',
    tags: ['shipping', 'bob go', 'pargo'],
  },
  {
    sourceKey: 'ship-handling-fee',
    title: 'Is there a handling fee on delivery?',
    question: 'Why is delivery charged on top of the item?',
    answer:
      "No handling fee is added. Delivery is the courier's live rate for the parcel, quoted at checkout and paid by the buyer. Multiple items consolidated into one parcel produce one waybill. It never applies where no parcel is booked: firearm dealer transfers and in-person collection carry no delivery charge.",
    tags: ['shipping', 'fees'],
  },
  {
    sourceKey: 'ship-dispatch-window',
    title: 'How long does the seller have to dispatch?',
    question: 'How quickly must a seller ship my order?',
    answer:
      'Sellers must dispatch a courier order within 5 days of accepting it. A reminder goes to the seller roughly 24 hours before the deadline. If the window lapses with no dispatch, the system automatically refunds you in full — you do not need to do anything, and the refund records in your transaction history.',
    tags: ['shipping', 'dispatch', 'sla'],
  },
  {
    sourceKey: 'ship-auto-refund',
    title: 'What if the seller never ships?',
    question: 'What happens if my order is never dispatched?',
    answer:
      'For courier orders (door delivery or Pargo pickup), if the seller has not dispatched within 5 days of accepting, the system automatically refunds you in full and notifies both parties. The seller receives a strike, and repeat offenders are reviewed for suspension. Firearm dealer-transfer and collection orders are not auto-refunded — their logistics run differently, so our team monitors and chases those; contact [support](/support) if yours looks stuck.',
    tags: ['shipping', 'refunds', 'dispatch'],
  },
  {
    sourceKey: 'ship-collection',
    title: 'Can I collect my purchase in person?',
    question: 'Does All Outdoor support collection instead of courier?',
    answer:
      'Yes, where the seller offers it. A collection order has no courier cost and no delivery charge, and your payment is still held by All Outdoor. Once you have collected and inspected the item, confirm on the order page to release the payment to the seller. If a collection stalls, we nudge you to confirm and our team steps in on orders that stay unresolved.',
    tags: ['shipping', 'collection', 'delivery'],
  },
  {
    sourceKey: 'ship-tracking-waybill',
    title: 'How does shipping get booked and tracked?',
    question: 'Who books the courier and how do I track my parcel?',
    answer:
      'All Outdoor books the courier automatically the moment the seller accepts your order — the seller receives the waybill, label and drop-off PIN by SMS and email. From there, live tracking events appear on the order page for both sides, from collection through to delivery. Once your parcel lands, inspect it and confirm delivery to complete the order.',
    tags: ['shipping', 'tracking', 'waybill'],
  },

  // ── Firearms & compliance ──────────────────────────────────────────
  {
    sourceKey: 'firearm-dealer-transfer-steps',
    title: 'How does a firearm dealer transfer work?',
    question: 'What are the steps when I buy a firearm on All Outdoor?',
    answer:
      'Six steps: 1) at checkout you choose a SAPS-licensed dealer from our vetted directory; 2) the seller dispatches the firearm to that dealer by approved, insured courier; 3) the dealer receives, verifies and holds it; 4) you present your Competency Certificate, Possession Licence (or proof of a pending application) and ID at the dealer; 5) the dealer completes the SAPS transfer paperwork; 6) you confirm delivery on All Outdoor, which releases the seller payout. Your payment is held the whole time. Full detail: [Firearms Compliance](/firearms-compliance). Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'dealer transfer', 'compliance'],
  },
  {
    sourceKey: 'firearm-eligibility',
    title: 'Who may buy or sell a firearm on All Outdoor?',
    question: 'What are the requirements to trade firearms on the platform?',
    answer:
      'You must be 18 or older, a permanent resident of or lawfully present in South Africa, and hold a valid SAPS Competency Certificate for the relevant category. As a buyer you must either hold the relevant Possession Licence or have a pending application on file, and you may not be under a court order, interdict or licence revocation prohibiting possession. Sellers also complete identity verification before payouts are released. Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'eligibility', 'competency'],
  },
  {
    sourceKey: 'firearm-no-courier-to-door',
    title: 'Can a firearm be couriered to my door?',
    question: 'Will my firearm be delivered to my home?',
    answer:
      'No. By law a firearm cannot be couriered to a home address. Every firearm transfer on All Outdoor completes through a SAPS-licensed dealer: the seller sends the firearm to the dealer you chose at checkout, and you collect it there once the transfer paperwork is done. Attempting to transfer a firearm outside the dealer route breaches the Firearms Control Act and leads to a permanent ban and a report to SAPS. Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'delivery', 'dealer transfer'],
  },
  {
    sourceKey: 'firearm-ammo-p2p-ban',
    title: 'Can I sell ammunition to another member?',
    question: 'Is peer-to-peer ammo selling allowed?',
    answer:
      'No. Loose live ammunition may not be sold peer-to-peer between private individuals on All Outdoor — such listings are removed. Live-ammunition sales are restricted to SAPS-licensed dealer sellers where supported. Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'ammunition', 'compliance'],
  },
  {
    sourceKey: 'firearm-private-arrangement',
    title: 'What is the Private Arrangement option?',
    question: 'Can the buyer and seller meet at a dealer instead of couriering the firearm?',
    answer:
      'Yes, by mutual agreement at checkout. Under Private Arrangement both parties travel to a SAPS-licensed dealer of their joint choice and complete the transfer in person — intended for cases where both live in the same town and the round-trip courier cost would outweigh the sale value. The seller must accept your paid order within 48 hours; once they accept, both parties get each other’s contact details to coordinate the dealer visit. The payment is held by All Outdoor and released when the buyer confirms receipt, or automatically five days after the seller accepts the order if the buyer has not reported a non-delivery — whichever comes first. Either party can report a non-delivery before release, which holds the payment for review. The transfer must still complete through the dealer — it is not a route for off-platform deals. Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'private arrangement', 'dealer transfer'],
  },
  {
    sourceKey: 'firearm-saps534-paperwork',
    title: 'What is the SAPS 534 and who completes it?',
    question: 'What paperwork do I complete when my firearm sells?',
    answer:
      "The SAPS 534 'Transfer of Firearm Ownership' form records the change of ownership. When your firearm sells via dealer transfer, All Outdoor emails you the form pre-filled with the details we already hold (your particulars and the firearm details). After the dealer transfer, you upload photos of the completed, dealer-stamped SAPS 534 (block letters only), the dealer's stock-register entry and the serial number; once verified, your payout is released. Confirm specifics with your DFO or a firearms attorney.",
    tags: ['firearms', 'saps 534', 'paperwork', 'selling'],
  },
  {
    sourceKey: 'firearm-licence-expiry',
    title: 'Why was my firearm listing delisted?',
    question: 'What happens when my firearm licence is close to expiry?',
    answer:
      'A firearm cannot be listed on a licence that is within 30 days of expiry. If your licence expires in 31–90 days you get a warning when you list and again as expiry approaches; once the licence comes within 30 days of expiry the listing is automatically delisted. Renew the licence, then relist. Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'licence', 'listings'],
  },
  {
    sourceKey: 'firearm-what-counts',
    title: 'What counts as a firearm needing dealer transfer?',
    question: 'Do barrels or receivers need a dealer transfer too?',
    answer:
      'Yes. Dealer transfer applies to any FCA-regulated handgun, rifle or shotgun, firearm barrels (even when sold separately), serial-numbered receivers or frames, and anything else the FCA requires a Possession Licence to acquire. Restricted suppressors are not normally listable. Scopes, optics, slings, holsters, magazines within legal capacity, safes and range gear are not firearms for this policy and ship by normal courier. Confirm specifics with your DFO or a firearms attorney.',
    tags: ['firearms', 'barrels', 'compliance'],
  },

  // ── KYC & payouts ──────────────────────────────────────────────────
  {
    sourceKey: 'kyc-why-required',
    title: 'Why do sellers verify their identity?',
    question: 'Why does ALL Outdoor require identity verification?',
    answer:
      'Identity verification keeps the marketplace trustworthy: buyers know a verified person stands behind every payout, fraud risk drops, and for firearm sales it lets us complete the legally required transfer paperwork. Sellers must be verified before any payout is released. Buyers do not need identity verification for ordinary purchases — firearm buyers are identified through the regulated dealer-transfer process instead.',
    tags: ['kyc', 'verification', 'selling'],
  },
  {
    sourceKey: 'kyc-how-it-works',
    title: 'How does identity verification work?',
    question: 'What happens during identity verification?',
    answer:
      'Three quick steps at [verify your identity](/kyc/verify): 1) give consent; 2) enter your SA ID number, which is checked against Home Affairs records; 3) take a selfie, which is matched to your official ID photo. The check is performed by VerifyNow. Your ID number is stored encrypted, and your selfie is not stored after the match.',
    tags: ['kyc', 'verifynow', 'home affairs'],
  },
  {
    sourceKey: 'kyc-payout-gates',
    title: "Why can't I receive my payout yet?",
    question: 'What do I need before All Outdoor pays me out?',
    answer:
      'Two gates: your seller profile must be complete (SA ID and banking details captured) and your identity must be verified. Verification is prompted automatically at your first sale, and your money waits safely — held, not lost — until both are done. Track what is outstanding and what you are owed on [My earnings](/my/earnings).',
    tags: ['kyc', 'payouts', 'selling'],
  },
  {
    sourceKey: 'kyc-bank-details',
    title: 'Whose bank account can payouts go to?',
    question: "Can All Outdoor pay my money into someone else's account?",
    answer:
      'No. Payouts go only to a bank account in your own name — we do not pay out to third parties. Before your first payout, our team reviews that the account-holder name matches your verified identity. You can update your banking details on your profile at any time; a change may trigger that review again. This protects your money if your account is ever compromised.',
    tags: ['payouts', 'banking', 'kyc'],
  },
  {
    sourceKey: 'kyc-payout-timing',
    title: 'When are payouts paid?',
    question: 'How long after my sale do I get paid?',
    answer:
      'Once the buyer confirms delivery (or, for a firearm, the dealer transfer is verified), your payout is queued and paid by EFT through our daily payment run on business days. Every sale, fee and payout is itemised on [My earnings](/my/earnings). First-time sellers: complete your profile and identity verification first, or the payout waits until you do.',
    tags: ['payouts', 'selling', 'eft'],
  },


  // ── Account & support ──────────────────────────────────────────────
  {
    sourceKey: 'account-get-help',
    title: 'How do I contact All Outdoor support?',
    question: 'Where do I get help with an order or my account?',
    answer:
      `Open a ticket at [Support](/support) — pick a category (general, payment, shipping/delivery, account, a listing, or other), describe the problem, and reply in the same thread when the team answers. You can also email ${SUPPORT_EMAIL}; include your order reference so we find it fast. For an item that has not arrived, report it from the order page — the seller's payout is not released while we check it. For a condition, description or change-of-mind issue, message the seller from the order page and, if you want it recorded, lodge a complaint.`,
    tags: ['support', 'tickets', 'help'],
  },
  {
    sourceKey: 'account-username-privacy',
    title: 'Is my real name shown to other users?',
    question: 'What do other members see about me?',
    answer:
      'Only your chosen username — never your real name or contact details. Usernames keep all communication and deal-making on the platform, which is what makes payment protection and dispute review possible, so never share your phone number or address in listings or messages. Personal information is handled in line with POPIA; see the [Privacy Policy](/privacy) for what we collect, why, and how long we keep it.',
    tags: ['account', 'privacy', 'username', 'popia'],
  },
  {
    sourceKey: 'account-rules',
    title: 'What are the basic account rules?',
    question: 'Can I have more than one All Outdoor account?',
    answer:
      `No — one account per person. You must be 18 or older, keep your credentials confidential (never share access), and notify us immediately at ${SUPPORT_EMAIL} of any unauthorised use. You are responsible for all activity on your account, including listings, bids, offers and payments. You can close your account at any time; the [Terms](/terms) carry the full rules.`,
    tags: ['account', 'rules', 'terms'],
  },

  // ── Discovery features (G4 gap-fill) ────────────────────────────────
  {
    sourceKey: 'wanted-how-it-works',
    title: 'How do Wanted ads work?',
    question: "How do I post that I'm looking for something, and what happens?",
    answer:
      "Can't find what you want? Post a Wanted ad describing it — make, model, condition, budget — and sellers who have a match come to you. It's completely free to post: no upfront fees to advertise. A seller responds by linking one of their own active listings; you then buy it through the normal protected checkout, with your payment held until you receive the item. Only usernames are shared, so your deal stays on-platform. Post one at [Wanted](/wanted/new).",
    tags: ['wanted', 'buying', 'demand'],
  },
  {
    sourceKey: 'saved-searches',
    title: 'How do saved searches work?',
    question: 'Can I be told when a matching item is listed?',
    answer:
      "Yes. Save any search and All Outdoor watches the marketplace for you — when a new listing matches, you get an alert. It's the fastest way to be first on hard-to-find items without checking back every day. You can turn alerts on or off per saved search. Manage them at [Saved searches](/saved-searches). Still nothing? Post a free Wanted ad and let sellers come to you.",
    tags: ['saved searches', 'alerts', 'buying'],
  },
  {
    sourceKey: 'wishlist',
    title: 'What does the wishlist do?',
    question: 'How do I save an item, and will I be told if the price drops?',
    answer:
      'Tap the heart on any listing to add it to your wishlist — your shortlist for comparing before you commit. Everything you save sits together at [Wishlist](/wishlist). Prices and availability can change and popular items sell, so a wishlist is a reminder to act rather than a price-lock — grab a good deal before it goes. Want a hand deciding between saved items? Just ask me to compare them.',
    tags: ['wishlist', 'saved', 'buying'],
  },
  {
    sourceKey: 'notifications-manage',
    title: 'How do I manage my notifications?',
    question: 'How do I change or stop the emails and SMSes?',
    answer:
      "Your activity feed lives at [Notifications](/notifications) — offers, bids, dispatch and delivery updates, payout news and disputes. Important events also reach you by SMS and email. You can tune which channels you get in [Settings](/settings). Some messages tied to money or safety (like payment and dispute updates) are always sent so you never miss something that needs you.",
    tags: ['notifications', 'settings', 'account'],
  },

  // ── Buyer-side flows (G4 gap-fill) ──────────────────────────────────
  {
    sourceKey: 'auction-bidder-guide',
    title: 'How do I bid, and what happens if I win?',
    question: 'How does bidding work and what must I do when I win an auction?',
    answer:
      "Enter any amount at or above the next minimum — you can bid again any time before the auction ends. Better: set an auto-bid (your maximum) and All Outdoor bids the smallest amount needed to keep you in front, up to your max, so you don't have to watch the clock. A bid in the final moments extends the deadline (no last-second snipes). Your bid is binding. When you win, you pay through normal checkout within the payment window, with your payment held until delivery; firearms complete via a licensed-dealer transfer.",
    tags: ['auction', 'bidding', 'buying'],
  },
  {
    sourceKey: 'cart-multi-buy',
    title: 'Can I buy several items in one order?',
    question: 'How do I buy multiple items at once and combine shipping?',
    answer:
      'Yes — your cart can hold several Marketplace items, from one seller or several. It can also include accepted Make-an-Offer purchases on BUY_NOW listings, alongside ordinary items or other accepted BUY_NOW offers. Ordinary lines use the listed price × quantity; an accepted-offer line uses the agreed price (including an accepted counter) × the quantity accepted. You pay one Platform Fee for the whole order, plus delivery, with one delivery charge per courier parcel. An accepted offer keeps its original payment deadline. Accepted auction offers stay standalone and cannot go in the cart. Open your cart at [Cart](/cart).',
    tags: ['cart', 'buying', 'shipping'],
  },

  // ── Operational rules (G4 gap-fill) ─────────────────────────────────
  {
    sourceKey: 'firearm-dealer-stock-required',
    title: 'Why must I add a dealer when listing a firearm?',
    question: "Why can't I save my firearm listing without dealer details?",
    answer:
      'When you list a firearm or barrel you must say where you plan to dealer-stock it — the dealer name, province and area — and it is required before the listing can go live. This is because every firearm sale completes through a licensed-dealer transfer, so buyers need to know where the item will move through. It also applies to older firearm listings, which are asked to fill it in when next edited. You still add the serial and a licence photo too, all verified.',
    tags: ['firearms', 'selling', 'dealer'],
  },
  {
    sourceKey: 'payment-window-reference',
    title: 'What if I pay late or use the wrong reference?',
    question: 'I paid by EFT but my order is not confirmed — what now?',
    answer:
      `Always pay using the exact unique reference shown at checkout — that is how your EFT is matched to your order automatically. If you leave it out or use the wrong one, the payment can sit unmatched and your order stays pending until it is reconciled, which can take longer or need a hand. If your reference was wrong or the order looks stuck, contact ${SUPPORT_EMAIL} with your proof of payment and I can help you draft a ticket. Orders have a pay-by window; pay within it so the item is held for you.`,
    tags: ['payments', 'eft', 'reference'],
  },
  {
    sourceKey: 'seller-strikes',
    title: 'What happens if I do not dispatch on time?',
    question: 'What is a seller strike and what does it lead to?',
    answer:
      "Sellers have a 5-day window from accepting a sale to dispatch it. Miss it and the order is auto-refunded to the buyer and you receive a strike. Strikes count against your seller standing and trust score; repeat non-dispatch is reviewed and can lead to selling being restricted or the account suspended. The fix is simple: only accept sales you can ship, add tracking when you dispatch, and keep your identity verification and banking details current so nothing stalls. Your standing shows on your [Dashboard](/dashboard).",
    tags: ['selling', 'dispatch', 'standing'],
  },
  {
    sourceKey: 'top-seller-criteria',
    title: 'How do I become a Top Seller?',
    question: 'What do I need to do to qualify for Top Seller status?',
    answer:
      'Top Seller is earned, not bought — it reflects a track record of completed sales and strong buyer ratings, with your identity verification and profile complete and no recent strikes for late dispatch. Keep delivering on time and keeping buyers happy and you climb toward it. The reward is trust and visibility: it signals reliability to buyers. Track your progress on your [Dashboard](/dashboard).',
    tags: ['top seller', 'selling', 'tiers'],
  },
  {
    sourceKey: 'verified-expert-badge',
    title: 'What is the Verified Expert badge?',
    question: 'How do I earn the Verified Expert badge?',
    answer:
      "Verified Expert is a badge shown on your profile for members recognised for genuinely helpful, accurate contributions to the All Outdoor community — knowledge our team has reviewed and verified. Once you've contributed enough verified answers, the badge appears on your public profile and listings, signalling to buyers that you know your gear. It recognises expertise and knowledge-sharing rather than sales volume.",
    tags: ['badge', 'expert', 'community'],
  },
  {
    sourceKey: 'prohibited-items',
    title: 'What can I not list or ship?',
    question: 'Are there items I am not allowed to sell?',
    answer:
      'Every listing is checked before it goes live to keep prohibited items off the platform. You may not list anything illegal to sell in South Africa, counterfeit goods, or items you are not entitled to sell. Some items are dealer-only or restricted (for example suppressors are not normally listable), and firearms and ammunition have their own rules — firearms complete through a licensed dealer and are never couriered to a door, and person-to-person ammunition sales are not allowed. See the [Acceptable Use Policy](/acceptable-use) and [Firearms Compliance](/firearms-compliance), or ask me before you list.',
    tags: ['listing', 'prohibited', 'rules'],
  },
  {
    sourceKey: 'account-deletion-data',
    title: 'How do I delete my account or request my data?',
    question: 'Can I have my data erased, and what is kept?',
    answer:
      `You can close your account at any time and request access to or deletion of your personal information under POPIA — email ${SUPPORT_EMAIL}. Some records must be kept even after closure: transaction and financial records for legal and tax reasons, and — where you have bought or sold a firearm — the encrypted copy of your SA ID is retained for firearm-transfer (SAP 534) compliance rather than being purged. The [Privacy Policy](/privacy) sets out exactly what we hold, why, and for how long.`,
    tags: ['account', 'privacy', 'popia'],
  },
];
