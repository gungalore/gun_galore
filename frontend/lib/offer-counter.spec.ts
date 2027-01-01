import { describe, expect, it } from 'vitest';
import {
  canCounterOffer,
  clampCounterCents,
  counterAmountError,
  counterInputFromCents,
  initialCounterCents,
  parseCounterAmount,
  stepCounterCents,
} from './offer-counter';

describe('seller counter-offer bounds', () => {
  it('allows any amount above the offer and up to the asking price', () => {
    expect(counterAmountError(70_001, 70_000, 100_000)).toBeNull();
    expect(counterAmountError(99_999, 70_000, 100_000)).toBeNull();
    expect(counterAmountError(100_000, 70_000, 100_000)).toBeNull();
  });

  it('blocks the offer amount itself and amounts above the ask', () => {
    expect(counterAmountError(70_000, 70_000, 100_000)).toMatch(
      /higher than the buyer's offer/,
    );
    expect(counterAmountError(69_999, 70_000, 100_000)).toMatch(/higher/);
    expect(counterAmountError(100_001, 70_000, 100_000)).toMatch(
      /cannot be higher than your asking price/,
    );
  });

  it('treats an offer at the asking price as one to accept, not counter', () => {
    expect(canCounterOffer(100_000, 100_000)).toBe(false);
    expect(canCounterOffer(100_001, 100_000)).toBe(false);
    expect(counterAmountError(100_001, 100_000, 100_000)).toMatch(
      /accept it instead/,
    );
  });

  it('keeps the lower bound but no ceiling when the listing has no asking price', () => {
    expect(canCounterOffer(70_000, null)).toBe(true);
    expect(counterAmountError(120_000, 70_000, null)).toBeNull();
    expect(counterAmountError(70_000, 70_000, null)).toMatch(/higher/);
  });

  it('starts the stepper on a valid amount even for a narrow range', () => {
    expect(initialCounterCents(70_000, 100_000)).toBe(90_000);
    expect(initialCounterCents(20_000, 20_001)).toBe(20_001);
    expect(initialCounterCents(99_000, 99_999)).toBe(99_999);
    expect(initialCounterCents(20_000, null)).toBe(30_000);
  });

  it('steps by R100 without crossing either end of the range', () => {
    expect(stepCounterCents(99_500, 1, 70_000, 100_000)).toBe(100_000);
    expect(stepCounterCents(70_500, -1, 70_000, 100_000)).toBe(70_001);
    expect(clampCounterCents(150_000, 70_000, 100_000)).toBe(100_000);
    expect(clampCounterCents(1, 70_000, 100_000)).toBe(70_001);
  });

  it('parses and formats rand inputs to whole cents', () => {
    expect(parseCounterAmount('850.50')).toBe(85_050);
    expect(parseCounterAmount('  ')).toBeNull();
    expect(parseCounterAmount('not a number')).toBeNull();
    expect(counterInputFromCents(85_000)).toBe('850');
    expect(counterInputFromCents(85_050)).toBe('850.50');
  });
});
