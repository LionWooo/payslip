#!/usr/bin/env node
// Writes the demo desk into state/payslip.json and data/roster.example.csv.

import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { AnomaPayAdapter } from "../src/lib/anomapay.mjs";
import { buildDemoState, SHIELDED_BALANCE } from "../src/lib/demo.mjs";
import { saveState } from "../src/lib/store.mjs";

const adapter = await AnomaPayAdapter.create({ chainId: 56, mode: process.env.PAYSLIP_ANOMAPAY ?? "sdk" });
const state = buildDemoState(adapter);
await saveState(state);

// The sample roster is public key material only, so it ships with the repo and
// gives a reviewer 22 real pay addresses to paste in.
const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
await mkdir(dataDir, { recursive: true });
await writeFile(`${dataDir}roster.example.csv`, state.sampleCsv + "\n", "utf8");

console.log(`seeded employer ${state.employer.label} (${state.employer.payAddress.slice(0, 18)}…)`);
console.log(`shielded balance: ${SHIELDED_BALANCE} ${adapter.token.symbol} (synthetic)`);
console.log(`roster: ${state.rosterRows.length} people, receipts key ${state.employer.receiptPublicKeyFingerprint}`);
