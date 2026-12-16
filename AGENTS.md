# AGENTS.md

Guidance for anyone (human or AI) continuing work on Payslip.

## Ground rules

1. **Never commit `state/`.** It holds an employer keyring and a receipt signing
   key. `.gitignore` covers it; keep it that way.
2. **Money is bigint.** `parseAmount` / `formatAmount` take the token's `decimals`
   as an argument on purpose. Do not add a float path "for convenience".
3. **The SDK seam is one file.** `src/lib/anomapay.mjs` is the only place that
   imports `@anomaorg/anoma-app-sdk`. If the SDK changes, that file changes.
4. **Simulated is a label, not a fallback.** Anything produced without the SDK
   must carry `mode: "simulated"` and `simulated: true` into the UI.
5. **Receipt claims are signed individually.** Adding a claim means adding it to
   `CLAIM_KEYS` and to the disclosure UI; never sign a blob and reveal fields out
   of it.
6. **Tests are the spec.** `npm test` must stay green, including the SDK-mode
   integration tests (they build real payloads offline).

## Commands

```bash
npm install      # one dependency
npm run seed     # fresh demo desk + data/roster.example.csv
npm start        # http://127.0.0.1:4173
npm test         # 48 tests
node scripts/verify.mjs   # 23 end-to-end checks → evidence/verification.json
```

## Style

- No frameworks, no bundler, no CSS pipeline. Readable files over tooling.
- Comments explain *why* (usually a protocol or privacy fact), not *what*.
- User-facing copy says what is published, not what is "secure".
