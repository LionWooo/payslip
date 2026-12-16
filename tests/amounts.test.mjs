import test from "node:test";
import assert from "node:assert/strict";
import { decimalPlaces, displayAmount, formatAmount, parseAmount } from "../src/lib/amounts.mjs";

const USDC_18 = { symbol: "USDC", decimals: 18 };
const USDC_6 = { symbol: "USDC", decimals: 6 };

test("parses human amounts into base units", () => {
  assert.equal(parseAmount("1,234.5", 18), 1234_500000000000000000n);
  assert.equal(parseAmount("0.000001", 18), 1_000000000000n);
  assert.equal(parseAmount("42", 6), 42_000000n);
  assert.equal(parseAmount("1.2300", 6), 1_230000n);
});

test("refuses more precision than the token has", () => {
  assert.throws(() => parseAmount("1.1234567", 6), /7 decimals/);
  assert.throws(() => parseAmount("1.1234567890123456789", 18), /19 decimals/);
});

test("the same text is a different number on BSC and on a 6-decimal chain", () => {
  const onBsc = parseAmount("1", USDC_18.decimals);
  const onSix = parseAmount("1", USDC_6.decimals);
  assert.equal(onBsc / onSix, 10n ** 12n);
});

test("rejects junk and negatives", () => {
  assert.throws(() => parseAmount("", 18), /empty/);
  assert.throws(() => parseAmount("12 USDC", 18), /not a decimal/);
  assert.throws(() => parseAmount("-5", 18), /not a decimal/);
});

test("formats back without trailing zeros", () => {
  assert.equal(formatAmount(1234_500000000000000000n, 18), "1234.5");
  assert.equal(formatAmount(1_000000n, 6), "1");
  assert.equal(formatAmount(0n, 18), "0");
});

test("displayAmount groups thousands and keeps the symbol", () => {
  assert.equal(displayAmount(50520_500000000000000000n, USDC_18), "50,520.5 USDC");
  assert.equal(displayAmount(3250_000000000000000000n, USDC_18), "3,250 USDC");
});

test("decimalPlaces reports what a human actually wrote", () => {
  assert.equal(decimalPlaces("2,000.00"), 0);
  assert.equal(decimalPlaces("1,950.5"), 1);
  assert.equal(decimalPlaces("1800"), 0);
});
