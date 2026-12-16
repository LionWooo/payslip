# Payslip

**Private payroll on AnomaPay. One shielded transaction per batch, and a receipt that proves only what an accountant needs.**

Built for the **BNB Chain Privacy Hackathon** (2026-12-15 → 2027-01-15),
**AnomaPay track — "Onchain Privacy Made Easy"**.

![Roster](evidence/screenshots/01-roster.png)

## The problem, in one payroll day

A five-person studio pays twenty-two contractors in stablecoins. Today every one
of those payments is a public row: who was paid, how much, and when. Moving to a
shielded pool fixes the amounts — and creates two new problems nobody mentions
in the pitch deck:

1. **The edge still leaks.** Deposits and withdrawals are public by design. If
   you shield 50,000 USDC and pay out 50,520 fifty minutes later, one subtraction
   re-links the whole batch to your wallet.
2. **A private payment proves nothing.** The payee cannot show an accountant, a
   landlord or a visa officer that they were paid. Privacy without selective
   disclosure is unusable for anyone with a bank account.

Payslip is the desk that handles both: it builds the real AnomaPay transaction,
tells you what the transaction publishes before you sign it, and gives every
payee a receipt where each line is signed separately.

## What it does

| Step | What happens | Where it shows |
| --- | --- | --- |
| **1. Roster** | Paste the sheet you already keep. Pay addresses are checked with the AnomaPay decoder, duplicates and amounts are checked against the token's decimals (18 on BNB Chain, not 6). | `src/lib/roster.mjs` |
| **2. Plan** | Pick a shape: one transaction for everyone, chunks of 8, or one by one — priced in public events and proof seconds. Then the leak check runs against the deposit and withdrawal you are about to make. | `src/lib/plan.mjs` |
| **3. Run** | One AnomaPay action per batch: the SDK selects resources, creates one output per payee encrypted to their pay address, and returns the change. The payload and its digest are kept. | `src/lib/anomapay.mjs`, `src/lib/payroll.mjs` |
| **4. Receipts** | Each payee gets a receipt whose claims are independently signed. They choose which claims to share; the verifier page checks each signature and shows nothing else. | `src/lib/receipts.mjs`, `src/verify-page.mjs` |

![Leak check](evidence/screenshots/02-plan-leaks.png)

Two things the leak check catches in the demo, both real:

- **A withdrawal that equals one person's pay** (high). Unshielding 1,950.5 USDC
  publishes that amount and the receiving wallet. NW-105's salary is 1,950.5. One
  deposit-and-withdraw pair identifies that person.
- **A deposit within 10% of the payout** (medium). The deposit is public with its
  wallet and timestamp; a matching payout is one subtraction away.

![Run](evidence/screenshots/03-run.png)

## What is real, and what is not

This matters more than the feature list, so it is written down instead of implied.

| Real | Synthetic |
| --- | --- |
| The `Parameters` payload: built by `@anomaorg/anoma-app-sdk` 2.0.1 (`TransferBuilder`, `ParametersDraftResolver`, `PayloadBuilder`, `.withAuthorization()`), one consumed resource + one created resource per payee + change, signed action tree. | The employer's shielded balance. It is minted in memory by `scripts/seed.mjs` from a fixed seed; no chain funds back it, and nothing is submitted. |
| Pay addresses: decoded and CRC-checked by the SDK; the 22 demo addresses are real AnomaPay pay addresses derived from fixed seeds. | The proving step. No proof is generated, because the demo does not talk to the proving service. |
| Receipts: Ed25519 signatures over salted per-claim payloads, bound to one receipt id and one employer key. Tampering, transplanting a claim onto another receipt, and re-signing under a different employer key all fail (covered by tests). | The accountant's workflow around them; the verification page is the whole product. |
| Leak findings: derived from AnomaPay's published privacy boundary — amounts and parties of shielded transfers are hidden; deposits, withdrawals, timing and resource counts are public. | Fee numbers. The chain config carries fee fields, but Payslip does not estimate a fee you would pay. |

**Not claimed:** zero-knowledge income proofs. A disclosed amount is disclosed
exactly. There is no "I earn at least X" without revealing the number, and the
UI never pretends otherwise.

## Run it

Needs Node.js 22+ and network access to install one dependency.

```bash
npm install
npm run seed        # demo desk: employer, 22 pay addresses, synthetic balance
npm start           # http://127.0.0.1:4173
```

Then: **Load sample roster** → **Plan & leak check** (try a deposit of `50000`
and a withdrawal of `1950.5`) → **Build payroll transaction** → **Receipts**.

```bash
npm test                          # 48 unit + integration tests
node scripts/verify.mjs           # 23 end-to-end checks on its own temporary desk
```

`scripts/verify.mjs` writes `evidence/verification.json` with the run id, the
per-batch digests, the resource counts and every check it made.

## How the pieces fit

```
web/            single-page UI (no build step)
src/server.mjs  static + API, node:http only
src/api.mjs     roster → plan → run → receipts → verify
src/lib/        amounts, roster, plan, anomapay (SDK seam), receipts, payroll, store
scripts/        seed.mjs (demo desk), verify.mjs (end-to-end evidence)
tests/          node:test, no framework
```

Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and
[docs/ANOMAPAY-INTEGRATION.md](docs/ANOMAPAY-INTEGRATION.md).

## Limits, stated plainly

- **Submission is not wired.** The demo stops at a signed payload. Going live
  means an AnomaPay account with funded resources, a Permit2 signature for the
  deposit, and the proving service; the steps are in
  [docs/ANOMAPAY-INTEGRATION.md](docs/ANOMAPAY-INTEGRATION.md).
- **The transfer logic key is a default, not a discovery.** SDK 2.0.1 no longer
  ships a chain registry, so `config/chains.json` carries Anoma's published BSC
  contract addresses and the SDK's `LEGACY_TRANSFER_LOGIC_REF`; override with
  `ANOMAPAY_TRANSFER_LOGIC_KEY` when Anoma publishes a new transfer logic.
- **Batching links the group.** One action with 22 resources tells an observer
  the team size and the payday. Payslip says so instead of hiding it, and offers
  chunking — which trades that for more public timestamps.
- **The desk is single-operator.** State is one JSON file with the employer's
  keys in it; it is gitignored, and the README of a production fork should say
  "put the keyring behind a KMS before anyone else touches it."

## AI assistance

Designed and implemented with an AI assistant (Claude) inside the Pickle
environment: architecture, code, tests and these documents, driven and reviewed
by the submitter. No generated code is presented as third-party work. All
external facts — contract addresses, SDK API, privacy guarantees — are cited to
Anoma's own documentation in `docs/ANOMAPAY-INTEGRATION.md`.

## License

MIT — see [LICENSE](LICENSE).
