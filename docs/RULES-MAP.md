# Rubric map — AnomaPay track, "Onchain Privacy Made Easy"

The track's provisional criteria (HackQuest page, read 2026-12-16):

> *Provisional criteria based on the partner brief.*
> - **AnomaPay integration or use** — Show how the entry puts AnomaPay to use or helps users adopt it.
> - **Real user value** — Identify the audience and demonstrate the value the entry delivers.
> - **Ease of use** — Show how the experience makes privacy easier to use or understand.
> - **Quality of the result** — Demonstrate a coherent, practical result. Technical depth is a plus.

## Criterion → evidence

| Criterion | Claim | Where to check |
| --- | --- | --- |
| AnomaPay integration or use | Payslip is a real client, not a mock: it builds one signed AnomaPay action per batch with the official SDK, including resource selection and change. | `src/lib/anomapay.mjs`; `tests/anomapay.test.mjs` (3 payees → 5 resources, 1 change); Run screen payload. |
| Real user value | Small studios and DAOs paying contractors: it replaces "20 public transfers" with a batch you can inspect, and it answers the question a private payment otherwise cannot — *prove I was paid*. | `README.md` "The problem, in one payroll day"; receipts flow; demo roster of 22. |
| Ease of use | Roster is a CSV the operator already has; the shape choice is three cards with transaction and proof-time costs; the leak check speaks in "this withdrawal matches NW-105's salary" instead of protocol jargon; a payee shares a link, and the verifier needs no wallet. | `web/`, `src/verify-page.mjs`, screenshot `05-verify.png`. |
| Quality of the result | Pure functions with 48 tests, 23 end-to-end checks, a stated real/simulated boundary, documented SDK 2.0.1 deviations, and a failure model. | `npm test`, `scripts/verify.mjs`, `evidence/verification.json`, `docs/ARCHITECTURE.md`. |

## Submission requirements (HackQuest, all four links)

| # | Requirement | State |
| --- | --- | --- |
| 1 | Project codebase | This repository (public, MIT). |
| 2 | App website | **Pending** — the app runs locally in one command; a public URL needs a host (see `docs/DEPLOY.md`). |
| 3 | X post introducing the product | **Draft** — `제출-준비.md` §X 소개글. Posting is the submitter's action. |
| 4 | Video pitch | **Script ready** — `docs/DEMO.md` (2 min, subtitle-first). Recording is the submitter's action. |

## Judging-safe statements

Say these, and only these:

- "Builds the same `Parameters` payload the AnomaPay backend proves, using the
  official SDK." (True; verified offline.)
- "The demo balance is synthetic and nothing is submitted." (True.)
- "Receipts are per-claim Ed25519 signatures, not zero-knowledge proofs." (True.)
- "Batch size and timing are public; amounts and parties are not — the leak check
  is built on that boundary." (True, and it is Anoma's own documented boundary.)

Do not say:

- "Private payroll is fully compliant" — compliance depends on the operator.
- "Zero-knowledge income proof" — not implemented.
- "Live on BNB Chain" — no transaction has been submitted from this build.
