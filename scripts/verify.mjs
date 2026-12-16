#!/usr/bin/env node
// End-to-end check against a real server process model: boot the app in-process,
// drive every API the UI uses, and assert the things a payroll operator would
// notice if they broke. Writes evidence/verification.json.

import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Its own desk, every time: the check must not depend on (or spend) the demo
// balance the screenshots were taken from.
const workdir = await mkdtemp(join(tmpdir(), "payslip-verify-"));
process.env.PAYSLIP_STATE = join(workdir, "payslip.json");

const { startServer } = await import("../src/server.mjs");
const { buildDemoState } = await import("../src/lib/demo.mjs");
const { saveState } = await import("../src/lib/store.mjs");
const { decodeDisclosure } = await import("../src/lib/receipts.mjs");

const EVIDENCE = fileURLToPath(new URL("../evidence/", import.meta.url));
const checks = [];

function check(name, condition, detail) {
  checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) throw new Error(`checkfailed: ${name} ${detail ?? ""}`);
}

async function main() {
  const started = await startServer({ port: 0 });
  check("server booted", started.adapter.mode === "sdk", `mode=${started.adapter.mode}`);
  await saveState(buildDemoState(started.adapter));

  const call = async (path, options = {}) => {
    const response = await fetch(`${started.url}${path}`, {
      headers: { "content-type": "application/json" },
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const type = response.headers.get("content-type") ?? "";
    const body = type.includes("json") ? await response.json() : await response.text();
    return { status: response.status, body };
  };

  const health = await call("/api/health");
  check("health", health.status === 200 && health.body.mode === "sdk");

  const state = await call("/api/state");
  check("roster loaded", state.body.roster.rows.length === 22, `rows=${state.body.roster.rows.length}`);
  check("roster valid", state.body.roster.ok === true);
  check("employer has shielded balance", BigInt(state.body.employer.shieldedUnits) > 0n);

  const sample = await call("/api/sample");
  check("sample csv served", sample.body.csv.startsWith("ref,name,pay_address,amount,note"));

  const badRoster = await call("/api/roster", {
    method: "POST",
    body: {
      csv: [
        "ref,name,pay_address,amount,note",
        "A-1,Test One,not-a-pay-address,100,x",
        "A-2,Test Two," + state.body.roster.rows[0].payAddress + ",0,x",
        "A-3,Test Three," + state.body.roster.rows[0].payAddress + ",1.1234567890123456789,dup",
      ].join("\n"),
    },
  });
  check("bad roster rejected", badRoster.body.roster.ok === false && badRoster.body.roster.errors === 3,
    `errors=${badRoster.body.roster.errors}`);

  // restore the demo roster
  await call("/api/roster", { method: "POST", body: { csv: sample.body.csv } });

  const plan = await call("/api/plan", {
    method: "POST",
    body: { batchSize: 8, deposit: { amountText: "50000", minutesAgo: 40 }, withdrawal: { amountText: "1950.5" } },
  });
  check("plan batches", plan.body.plan.length === 3, `batches=${plan.body.plan.length}`);
  check("deposit leak detected", plan.body.leaks.some((leak) => leak.id === "deposit-close" || leak.id === "deposit-exact"));
  check("withdrawal leak detected", plan.body.leaks.some((leak) => leak.id === "withdrawal-matches-payee"));
  check("three shapes offered", plan.body.shapes.length === 3);

  const run = await call("/api/runs", {
    method: "POST",
    body: { batchSize: 8, period: "2026-12", deposit: { amountText: "50000", minutesAgo: 40 } },
  });
  check("run built", run.status === 201 && run.body.run.mode === "sdk", `status=${run.status}`);
  const builtRun = run.body.run;
  check("three batches built", builtRun.batches.length === 3);
  check("receipts for everyone", builtRun.receiptIds.length === 22, `receipts=${builtRun.receiptIds.length}`);
  check("resource counts add up", builtRun.batches.every((batch) => batch.stats.created === batch.size + 1),
    JSON.stringify(builtRun.batches.map((batch) => batch.stats)));
  check("payloads carry real resources", builtRun.batches.every((batch) => Array.isArray(batch.parameters.resources)));

  const afterRun = await call("/api/state");
  const spent = BigInt(state.body.employer.shieldedUnits) - BigInt(afterRun.body.employer.shieldedUnits);
  check("balance decreased by the payout", spent === BigInt(builtRun.totals.units), `spent=${spent}`);

  const receipts = await call("/api/receipts");
  check("receipt list", receipts.body.receipts.length >= 22);

  const first = receipts.body.receipts[0];
  const disclosure = await call(`/api/receipts/${first.id}/disclose`, {
    method: "POST",
    body: { claims: ["amount", "period"] },
  });
  check("disclosure link", disclosure.body.ok && disclosure.body.disclosed.join(",") === "amount,period");

  const decoded = decodeDisclosure(disclosure.body.token);
  check("disclosure carries only chosen claims", decoded.claims.length === 2);

  const verified = await call("/api/verify", { method: "POST", body: { token: disclosure.body.token } });
  check("disclosure verifies", verified.body.ok === true);

  const tampered = structuredClone(decoded);
  tampered.claims[0].value = "999,999 USDC";
  const tamperedToken = Buffer.from(JSON.stringify(tampered), "utf8").toString("base64url");
  const rejected = await call("/api/verify", { method: "POST", body: { token: tamperedToken } });
  check("tampered claim rejected", rejected.body.ok === false);

  const page = await call(`/verify/${disclosure.body.token}`);
  check("verification page renders", page.status === 200 && String(page.body).includes("Signed by the payer"));

  await mkdir(EVIDENCE, { recursive: true });
  const evidence = {
    at: new Date().toISOString(),
    node: process.version,
    anomapay: { sdk: "@anomaorg/anoma-app-sdk", mode: started.adapter.mode, logicKey: started.adapter.logicKey },
    chain: started.adapter.chain,
    run: {
      id: builtRun.id,
      people: builtRun.totals.people,
      total: builtRun.totals.display,
      batches: builtRun.batches.map((batch) => ({
        size: batch.size,
        digest: batch.digest,
        resources: batch.stats,
      })),
      runCommitment: builtRun.runCommitment,
    },
    sampleReceiptDigest: builtRun.receiptIds[0],
    checks,
  };
  await writeFile(`${EVIDENCE}verification.json`, JSON.stringify(evidence, null, 2), "utf8");
  console.log(`✔ ${checks.length} checks passed`);
  console.log(`   run ${builtRun.id}: ${builtRun.totals.people} people, ${builtRun.totals.display}, ${builtRun.batches.length} batches`);
  console.log(`   evidence → evidence/verification.json`);

  await started.close();
}

main().catch((error) => {
  console.error("✘", error.message);
  process.exit(1);
});
