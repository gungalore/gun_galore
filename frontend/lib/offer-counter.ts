import { formatPrice } from './utils';

/**
 * Client-side mirror of the seller counter bounds enforced by OffersService.
 * Amounts are ZAR cents and per item, exactly like Offer.offerAmount.
 */

export function normalizeCounterAskingPrice(
  askingPrice?: number | null,
): number | null {
  return typeof askingPrice === 'number' &&
    Number.isFinite(askingPrice) &&
    askingPrice > 0
    ? askingPrice
    : null;
}

export function parseCounterAmount(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const rand = Number(trimmed);
  if (!Number.isFinite(rand)) return null;
  return Math.round(rand * 100);
}

export function counterInputFromCents(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

export function canCounterOffer(
  offerAmount: number,
  askingPrice?: number | null,
): boolean {
  const ask = normalizeCounterAskingPrice(askingPrice);
  return ask === null || offerAmount < ask;
}

export function counterAmountError(
  counterCents: number,
  offerAmount: number,
  askingPrice?: number | null,
): string | null {
  const ask = normalizeCounterAskingPrice(askingPrice);
  if (ask !== null && offerAmount >= ask) {
    return `This offer is already at or above your asking price of ${formatPrice(ask)} — accept it instead.`;
  }
  if (counterCents <= offerAmount) {
    return (
      "A counter must be higher than the buyer's offer of " +
      `${formatPrice(offerAmount)} — if you're happy with their price, use Accept.`
    );
  }
  if (ask !== null && counterCents > ask) {
    return `A counter cannot be higher than your asking price of ${formatPrice(ask)}.`;
  }
  return null;
}

export function clampCounterCents(
  counterCents: number,
  offerAmount: number,
  askingPrice?: number | null,
): number {
  const ask = normalizeCounterAskingPrice(askingPrice);
  const min = offerAmount + 1;
  if (ask !== null && min > ask) return offerAmount;
  return Math.min(ask ?? Number.POSITIVE_INFINITY, Math.max(min, counterCents));
}

/**
 * The starting point for the +/- controls. It stays inside the valid range
 * even when the asking price is only a few cents above the offer.
 */
export function initialCounterCents(
  offerAmount: number,
  askingPrice?: number | null,
): number {
  const ask = normalizeCounterAskingPrice(askingPrice);
  if (ask === null) {
    return Math.ceil((offerAmount + 1) / 10_000) * 10_000;
  }
  if (offerAmount >= ask) return offerAmount;
  const roundedMidpoint =
    Math.round((offerAmount + ask) / 2 / 10_000) * 10_000;
  return Math.min(ask, Math.max(offerAmount + 1, roundedMidpoint));
}

/** Move by one R100 step, clamping at the offer and asking-price ends. */
export function stepCounterCents(
  counterCents: number,
  direction: -1 | 1,
  offerAmount: number,
  askingPrice?: number | null,
): number {
  return clampCounterCents(
    counterCents + direction * 10_000,
    offerAmount,
    askingPrice,
  );
}
