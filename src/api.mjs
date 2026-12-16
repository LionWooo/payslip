// HTTP API. No framework: a small router over node:http so the whole surface
// is readable in one file and testable by calling handle() directly.

import { displayAmount } from "./lib/amounts.mjs";
import { createRun, employerView } from "./lib/payroll.mjs";
import { parseCsv, validateRoster } from "./lib/roster.mjs";
import { buildPlan, findLeaks, planShapes, PROOF_SECONDS_PER_RESOURCE_PAIR } from "./lib/plan.mjs";
import { decodeDisclosure, disclose, encodeDisclosure, verifyDisclosure } from "./lib/receipts.mjs";
import { loadState, saveState } from "./lib/store.mjs";
import { renderVerifyPage } from "./verify-page.mjs";

const JSON_LIMIT = 2 * 1024 * 1024;

export function createApi({ adapter, stateFile = null }) {
  async function getState() {
    return loadState();
  }

  async function rosterFromState(state) {
    const token = adapter.token;
    return validateRoster(state.rosterRows ?? [], {
      token,
      validatePayAddress: (address) => adapter.validatePayAddress(address),
    });
  }

  return async function handle(request) {
    const url = new URL(request.url, "http://localhost");
    const path = url.pathname;
    const method = request.method ?? "GET";

    try {
      if (path === "/api/health" && method === "GET") {
        return json({
          ok: true,
          mode: adapter.mode,
          sdkError: adapter.sdkError ?? null,
          chain: { name: adapter.chain.name, chainId: adapter.chain.chainId },
          token: adapter.token,
          proofSecondsPerResourcePair: PROOF_SECONDS_PER_RESOURCE_PAIR,
        });
      }

      if (path === "/api/state" && method === "GET") {
        const state = await getState();
        const roster = await rosterFromState(state);
        return json({
          ok: true,
          mode: adapter.mode,
          chain: { name: adapter.chain.name, chainId: adapter.chain.chainId, testnet: adapter.chain.testnet },
          token: adapter.token,
          employer: employerView(state),
          roster: {
            ok: roster.ok,
            rows: roster.rows,
            totalDisplay: displayAmount(roster.totalUnits, adapter.token),
            totalUnits: roster.totalUnits,
            errors: roster.errors,
          },
          runs: state.runs.map((run) => ({
            id: run.id,
            period: run.period,
            createdAt: run.createdAt,
            mode: run.mode,
            people: run.totals.people,
            totalDisplay: run.totals.display,
            batchSize: run.batchSize,
            runCommitment: run.runCommitment,
            batches: run.batches.map((batch) => ({ digest: batch.digest, size: batch.size })),
          })),
          receipts: state.receipts.map((receipt) => ({
            id: receipt.id,
            runId: receipt.runId,
            ref: receipt.ref,
            name: receipt.name,
            amountDisplay: receipt.amountDisplay,
            claims: receipt.bundle.claims.map((claim) => claim.k),
          })),
        });
      }

      if (path === "/api/sample" && method === "GET") {
        const state = await getState();
        return json({ ok: true, csv: state.sampleCsv ?? "" });
      }

      if (path === "/api/roster" && method === "POST") {
        const body = await readJson(request);
        const state = await getState();
        const rows = Array.isArray(body.rows) ? body.rows : parseCsv(body.csv ?? "");
        const roster = validateRoster(rows, {
          token: adapter.token,
          validatePayAddress: (address) => adapter.validatePayAddress(address),
        });
        state.rosterRows = roster.rows.map((row) => ({
          ref: row.ref,
          name: row.name,
          pay_address: row.payAddress,
          amount: row.amountText,
          note: row.note,
        }));
        await saveState(state);
        return json({
          ok: true,
          roster: {
            ok: roster.ok,
            rows: roster.rows,
            errors: roster.errors,
            errorRows: roster.errorRows,
            totalDisplay: displayAmount(roster.totalUnits, adapter.token),
          },
        });
      }

      if (path === "/api/plan" && method === "POST") {
        const body = await readJson(request);
        const state = await getState();
        const roster = await rosterFromState(state);
        const batchSize = Number(body.batchSize ?? roster.rows.length ?? 1) || 1;
        const deposit = body.deposit ?? null;
        const withdrawal = body.withdrawal ?? null;
        return json({
          ok: true,
          shapes: planShapes(roster.rows.filter((row) => row.status === "ok")),
          plan: buildPlan(roster.rows, batchSize, adapter.token),
          leaks: findLeaks({
            rows: roster.rows,
            token: adapter.token,
            batchSize,
            deposit,
            withdrawal,
            previousRuns: state.runs,
          }),
          rosterReady: roster.ok,
        });
      }

      if (path === "/api/runs" && method === "POST") {
        const body = await readJson(request);
        const state = await getState();
        const roster = await rosterFromState(state);
        const run = await createRun({
          state,
          adapter,
          rows: roster.rows,
          batchSize: Number(body.batchSize ?? roster.rows.length ?? 1) || 1,
          period: String(body.period ?? new Date().toISOString().slice(0, 7)),
          deposit: body.deposit ?? null,
          withdrawal: body.withdrawal ?? null,
        });
        await saveState(state);
        return json({ ok: true, run }, 201);
      }

      const runMatch = path.match(/^\/api\/runs\/([^/]+)$/);
      if (runMatch && method === "GET") {
        const state = await getState();
        const run = state.runs.find((entry) => entry.id === decodeURIComponent(runMatch[1]));
        if (!run) return json({ ok: false, error: "run not found" }, 404);
        return json({ ok: true, run });
      }

      if (path === "/api/receipts" && method === "GET") {
        const state = await getState();
        return json({
          ok: true,
          receipts: state.receipts.map((receipt) => ({
            id: receipt.id,
            runId: receipt.runId,
            ref: receipt.ref,
            name: receipt.name,
            amountDisplay: receipt.amountDisplay,
            claims: receipt.bundle.claims.map((claim) => claim.k),
            runCommitment: receipt.bundle.runCommitment,
          })),
        });
      }

      const receiptMatch = path.match(/^\/api\/receipts\/([^/]+)$/);
      if (receiptMatch && method === "GET") {
        const state = await getState();
        const receipt = state.receipts.find((entry) => entry.id === decodeURIComponent(receiptMatch[1]));
        if (!receipt) return json({ ok: false, error: "receipt not found" }, 404);
        return json({
          ok: true,
          receipt: {
            id: receipt.id,
            runId: receipt.runId,
            ref: receipt.ref,
            name: receipt.name,
            amountDisplay: receipt.amountDisplay,
            bundle: receipt.bundle,
          },
        });
      }

      const discloseMatch = path.match(/^\/api\/receipts\/([^/]+)\/disclose$/);
      if (discloseMatch && method === "POST") {
        const body = await readJson(request);
        const state = await getState();
        const receipt = state.receipts.find((entry) => entry.id === decodeURIComponent(discloseMatch[1]));
        if (!receipt) return json({ ok: false, error: "receipt not found" }, 404);
        const keys = Array.isArray(body.claims) ? body.claims : [];
        const bundle = disclose(receipt.bundle, keys, state.employer.receiptPublicKey);
        const token = encodeDisclosure(bundle);
        return json({
          ok: true,
          token,
          url: `/verify/${token}`,
          disclosed: bundle.claims.map((claim) => claim.k),
        });
      }

      if (path === "/api/verify" && method === "POST") {
        const body = await readJson(request);
        let disclosure;
        try {
          disclosure = decodeDisclosure(body.token);
        } catch {
          return json({ ok: false, error: "that link is not a Payslip disclosure" }, 400);
        }
        const result = verifyDisclosure(disclosure);
        return json({ ok: result.ok, result });
      }

      const verifyPageMatch = path.match(/^\/verify\/(.+)$/);
      if (verifyPageMatch && method === "GET") {
        let disclosure;
        try {
          disclosure = decodeDisclosure(decodeURIComponent(verifyPageMatch[1]));
        } catch {
          return html(renderVerifyPage({ error: "This link is not a Payslip disclosure." }), 400);
        }
        const result = verifyDisclosure(disclosure);
        return html(renderVerifyPage({ result }));
      }

      return json({ ok: false, error: "not found" }, 404);
    } catch (error) {
      const status = error.status ?? 400;
      return json({ ok: false, error: error.message }, status);
    }
  };
}

function json(body, status = 200) {
  return {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body, (key, value) => (typeof value === "bigint" ? value.toString() : value)),
  };
}

function html(body, status = 200) {
  return {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
    body,
  };
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > JSON_LIMIT) {
      const error = new Error("request body is too large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("request body is not valid JSON");
    error.status = 400;
    throw error;
  }
}
