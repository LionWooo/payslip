import test from "node:test";
import assert from "node:assert/strict";
import {
  createEmployerKeys,
  decodeDisclosure,
  disclose,
  encodeDisclosure,
  fingerprint,
  issueReceipt,
  verifyDisclosure,
} from "../src/lib/receipts.mjs";

const keys = createEmployerKeys();
const other = createEmployerKeys();

const claims = {
  payer: "Northwind Studio",
  payee: "Amara Osei",
  amount: "3,250 USDC",
  period: "2026-12",
  paid_at: "2026-12-16",
  run: "a".repeat(64),
};

const receipt = issueReceipt({
  employerKeys: keys,
  receiptId: "rcpt-0001",
  runId: "run-0001",
  runCommitment: "b".repeat(64),
  claims,
});

test("a receipt signs every claim it carries", () => {
  assert.equal(receipt.claims.length, 6);
  assert.deepEqual(receipt.claims.map((claim) => claim.k), Object.keys(claims));
  assert.ok(receipt.claims.every((claim) => claim.salt.length === 32));
});

test("disclosing two claims releases only those two", () => {
  const bundle = disclose(receipt, ["amount", "period"], keys.publicKey);
  assert.deepEqual(bundle.claims.map((claim) => claim.k), ["amount", "period"]);
  const verified = verifyDisclosure(bundle);
  assert.equal(verified.ok, true);
  assert.deepEqual(verified.claims, [
    { k: "amount", value: "3,250 USDC" },
    { k: "period", value: "2026-12" },
  ]);
  assert.equal(verified.employer, fingerprint(keys.publicKey));
});

test("the full bundle verifies too", () => {
  const bundle = disclose(receipt, Object.keys(claims), keys.publicKey);
  assert.equal(verifyDisclosure(bundle).ok, true);
});

test("editing a disclosed value breaks the signature", () => {
  const bundle = disclose(receipt, ["amount"], keys.publicKey);
  bundle.claims[0].value = "999,999 USDC";
  const verified = verifyDisclosure(bundle);
  assert.equal(verified.ok, false);
  assert.deepEqual(verified.rejected, [{ k: "amount", reason: "signature does not verify" }]);
});

test("a claim cannot be transplanted onto another receipt id", () => {
  const bundle = disclose(receipt, ["amount"], keys.publicKey);
  bundle.receiptId = "rcpt-9999";
  assert.equal(verifyDisclosure(bundle).ok, false);
});

test("a claim cannot be re-signed under a different employer key", () => {
  const bundle = disclose(receipt, ["amount"], keys.publicKey);
  bundle.employerPublicKey = other.publicKey;
  assert.equal(verifyDisclosure(bundle).ok, false);
});

test("unknown claim keys never reach the verifier", () => {
  const bundle = disclose(receipt, ["amount"], keys.publicKey);
  bundle.claims.push({ k: "salary_band", value: "senior", salt: "00", sig: "AAAA" });
  const verified = verifyDisclosure(bundle);
  assert.equal(verified.ok, false);
  assert.equal(verified.claims.length, 1);
  assert.deepEqual(verified.rejected.map((entry) => entry.k), ["salary_band"]);
});

test("an empty disclosure is refused at creation time", () => {
  expectError(() => disclose(receipt, [], keys.publicKey), /at least one claim/);
});

test("a disclosure survives a URL-safe round trip", () => {
  const bundle = disclose(receipt, ["amount", "period"], keys.publicKey);
  const token = encodeDisclosure(bundle);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.equal(verifyDisclosure(decodeDisclosure(token)).ok, true);
});

test("a receipt for a different payer does not verify under this key", () => {
  const foreign = issueReceipt({
    employerKeys: other,
    receiptId: "rcpt-0002",
    runId: "run-0002",
    runCommitment: "c".repeat(64),
    claims: { amount: "1 USDC" },
  });
  const bundle = disclose(foreign, ["amount"], keys.publicKey);
  assert.equal(verifyDisclosure(bundle).ok, false);
});

function expectError(fn, pattern) {
  assert.throws(fn, pattern);
}
