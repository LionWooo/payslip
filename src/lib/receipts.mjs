// Receipts that prove one payment without publishing the payroll.
//
// A private payment leaves the payee with nothing an accountant, a landlord or a
// visa officer can check. A normal receipt fixes that by publishing everything.
// Payslip signs each claim separately with an Ed25519 key the employer controls:
// the payee can hand over "amount" and "period" while the pay address, the rest
// of the roster and every other payment stay behind.
//
// What this is: per-claim signatures over salted claims, bound to one receipt
// and one run commitment. What this is not: a zero-knowledge range proof. A
// disclosed amount is disclosed exactly; the tool never claims "income above X"
// without revealing the number.

import { createHash, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { canonical } from "./canonical.mjs";

export const CLAIM_KEYS = ["payer", "payee", "amount", "period", "paid_at", "run"];

export function createEmployerKeys() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

export function fingerprint(publicKeyPem) {
  return createHash("sha256").update(publicKeyPem).digest("hex").slice(0, 16);
}

function signingPayload({ key, value, salt, receiptId, employerFingerprint }) {
  return Buffer.from(
    canonical({ v: 1, k: key, value, salt, receiptId, employer: employerFingerprint }),
    "utf8",
  );
}

/**
 * Build a receipt bundle. Claims keep their salt and signature; only the
 * receipt holder can choose what leaves the device.
 */
export function issueReceipt({ employerKeys, receiptId, runId, runCommitment, claims }) {
  const employer = fingerprint(employerKeys.publicKey);
  const signedAnswers = [];
  for (const [key, value] of Object.entries(claims)) {
    if (!CLAIM_KEYS.includes(key)) throw new Error(`unknown claim: ${key}`);
    if (value === undefined || value === null || value === "") continue;
    const salt = randomBytes(16).toString("hex");
    const signature = sign(
      null,
      signingPayload({ key, value, salt, receiptId, employerFingerprint: employer }),
      employerKeys.privateKey,
    ).toString("base64");
    signedAnswers.push({ k: key, value, salt, sig: signature });
  }
  return {
    v: 1,
    receiptId,
    runId,
    runCommitment,
    employer,
    claims: signedAnswers,
  };
}

/** Claims that exist on a receipt, for the disclosure UI. */
export function claimKeys(receipt) {
  return receipt.claims.map((claim) => claim.k);
}

/**
 * Hand a subset of claims to a third party. Order of `keys` is preserved so the
 * disclosure reads the way the payee arranged it.
 */
export function disclose(receipt, keys, employerPublicKey) {
  const wanted = Array.isArray(keys) ? keys : [];
  const picked = wanted
    .map((key) => receipt.claims.find((claim) => claim.k === key))
    .filter(Boolean);
  if (picked.length === 0) throw new Error("choose at least one claim to disclose");
  return {
    v: 1,
    receiptId: receipt.receiptId,
    employerPublicKey,
    // Copies, not references: a caller that edits a disclosure must never be
    // able to change the receipt it came from.
    claims: picked.map((claim) => ({ ...claim })),
  };
}

/**
 * Verify a disclosure. Returns only the claims that actually verified, so a
 * doctored payload cannot smuggle an extra line into the result.
 */
export function verifyDisclosure(disclosure) {
  const result = {
    ok: false,
    receiptId: disclosure?.receiptId ?? null,
    employer: null,
    claims: [],
    rejected: [],
  };
  if (!disclosure || !Array.isArray(disclosure.claims) || typeof disclosure.employerPublicKey !== "string") {
    return result;
  }
  let employer;
  try {
    employer = fingerprint(disclosure.employerPublicKey);
  } catch {
    return result;
  }
  result.employer = employer;

  for (const claim of disclosure.claims) {
    const validShape =
      claim &&
      typeof claim.k === "string" &&
      typeof claim.value === "string" &&
      typeof claim.salt === "string" &&
      typeof claim.sig === "string" &&
      CLAIM_KEYS.includes(claim.k);
    if (!validShape) {
      result.rejected.push({ k: claim?.k ?? null, reason: "malformed" });
      continue;
    }
    let good = false;
    try {
      good = verify(
        null,
        signingPayload({
          key: claim.k,
          value: claim.value,
          salt: claim.salt,
          receiptId: disclosure.receiptId,
          employerFingerprint: employer,
        }),
        disclosure.employerPublicKey,
        Buffer.from(claim.sig, "base64"),
      );
    } catch {
      good = false;
    }
    if (good) result.claims.push({ k: claim.k, value: claim.value });
    else result.rejected.push({ k: claim.k, reason: "signature does not verify" });
  }
  result.ok = result.claims.length > 0 && result.rejected.length === 0;
  return result;
}

export function encodeDisclosure(disclosure) {
  return Buffer.from(canonical(disclosure), "utf8").toString("base64url");
}

export function decodeDisclosure(token) {
  const text = Buffer.from(String(token ?? ""), "base64url").toString("utf8");
  return JSON.parse(text);
}
