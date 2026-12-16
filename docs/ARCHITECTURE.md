# Architecture

Payslip is four pure modules, one SDK seam, and a thin HTTP layer. Everything
that could move money is a pure function that tests can call without a network.

```
browser (web/app.js)
   │  JSON over fetch
   ▼
src/server.mjs ── static files
   │
   ▼
src/api.mjs ── roster → plan → run → receipts → verify
   │
   ├── src/lib/roster.mjs    CSV in, validated rows out
   ├── src/lib/plan.mjs      shapes, batches, leak findings
   ├── src/lib/payroll.mjs   one run: batches → signed payloads → receipts
   ├── src/lib/anomapay.mjs  the SDK seam (real payloads or an honest stand-in)
   ├── src/lib/receipts.mjs  per-claim Ed25519 receipts + disclosure
   ├── src/lib/amounts.mjs   bigint money, token decimals
   ├── src/lib/canonical.mjs deterministic JSON + sha256 commitments
   └── src/lib/store.mjs     one JSON file (state/payslip.json, gitignored)
```

## The run path, precisely

1. **Roster** arrives as CSV text or JSON rows. `validateRoster` produces one row
   per person with `issues[]`. The pay-address check is injected, so the API uses
   the SDK's CRC-checked decoder and tests use a stub.
2. **Plan** chunks valid rows. `planShapes` prices three shapes in public
   transactions and proof seconds (`20s × (receivers + 1)`, the SDK's own rule of
   thumb). `findLeaks` runs the checks described in the README.
3. **Run** calls `adapter.buildBatch` once per batch:
   - revive serialized resources (`quantity` string → bigint),
   - `ParametersDraftResolver.addReceiver()` per payee,
   - `resolver.build(resources)` → `PayloadBuilder(...).withAuthorization()` →
     `Parameters`.
   - The digest is `sha256(canonical(parameters))`, so the same payload always
     hashes the same way regardless of key order or bigint formatting.
   - The change resource from that action becomes the balance the next batch
     spends (`changeResourcesFrom`), instead of assuming "input − total".
4. **Receipts** are issued per payee: six claims (payer, payee, amount, period,
   paid_at, run commitment), each with its own salt and signature.
5. **Disclosure** picks a subset of those signed claims and returns a URL-safe
   token. `verifyDisclosure` recomputes each signature against the receipt id and
   the employer key in the payload, and returns only claims that verified.

## Why the receipt is signed per claim

A single signature over the whole receipt can only be verified by revealing the
whole receipt. Signing `(k, value, salt, receiptId, employerFingerprint)` per
claim lets a payee hand over `amount` and `period` and nothing else, while the
signature stays bound to *that* receipt (a claim cannot be moved to another
receipt id) and to *that* employer key (a claim cannot be re-signed by someone
else). Salts stop a verifier from matching two disclosures by equality of the
signed message.

What is deliberately absent: range proofs. Proving "≥ 3,000" without revealing
the number needs a ZK circuit; claiming it with a signature would be a lie, so
the tool does not offer it.

## State

`state/payslip.json`:

```json
{
  "employer": { "label", "payAddress", "keyring": {…}, "receiptPublicKey", "receiptPrivateKey" },
  "resources": [ { "isEphemeral": false, "quantity": "…", "logicRef": "…", "erc20TokenAddress": "…" } ],
  "rosterRows": [ … ],
  "runs": [ { "id", "runCommitment", "batches": [{ "digest", "stats", "parameters" }], "receiptIds": [] } ],
  "receipts": [ { "id", "ref", "bundle": { "claims": [ { "k", "value", "salt", "sig" } ] } } ]
}
```

Keys live in this file because this is a single-operator, self-hosted desk. It is
gitignored, `scripts/seed.mjs` regenerates a demo version, and a production fork
would move `keyring` and `receiptPrivateKey` behind a KMS (noted in the README).

## Failure modes that are handled on purpose

| Failure | Behaviour |
| --- | --- |
| Roster has any invalid row | The run endpoint refuses; the UI disables the button. Partial payrolls are the expensive kind of bug. |
| Pay address fails the decoder | Row-level error naming the person; no payload is built. |
| Amount has more precision than the token | Refused at parse time with the token's decimals in the message. |
| Batch total exceeds the shielded balance | The SDK's own `InsufficientResourcesError` surfaces as a 400, not a silent short payment. |
| SDK missing | Adapter falls back to `simulated` and every screen says so; payloads carry `simulated: true`. |
| Tampered disclosure | Signature check fails, page says "This link proves nothing", no partial claims shown. |
