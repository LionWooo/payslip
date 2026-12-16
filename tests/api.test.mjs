import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

// Isolated state: this test never touches the demo desk.
const dir = await mkdtemp(join(tmpdir(), "payslip-test-"));
process.env.PAYSLIP_STATE = join(dir, "payslip.json");

const { startServer } = await import("../src/server.mjs");
const { saveState, emptyState } = await import("../src/lib/store.mjs");
const { createEmployerKeys, fingerprint } = await import("../src/lib/receipts.mjs");
const { rowsToCsv } = await import("../src/lib/roster.mjs");

const started = await startServer({ port: 0 });
const adapter = started.adapter;
test.after(() => started.close());

const ikm = (n) => createHash("sha256").update(`api-test:${n}`).digest();
let sampleCsv = "";

if (adapter.mode === "sdk") {
  const employer = adapter.newKeyring(ikm("employer"));
  const receiptKeys = createEmployerKeys();
  const people = ["one", "two", "three"].map((name, index) => ({
    ref: `T-${index + 1}`,
    name,
    pay_address: adapter.payAddress(adapter.newKeyring(ikm(name))),
    amount: String(100 * (index + 1)),
    note: "",
  }));
  const state = emptyState();
  state.employer = {
    label: "Test Studio",
    payAddress: adapter.payAddress(employer),
    keyring: adapter.keyringToJson(employer),
    receiptPublicKey: receiptKeys.publicKey,
    receiptPrivateKey: receiptKeys.privateKey,
    receiptPublicKeyFingerprint: fingerprint(receiptKeys.publicKey),
  };
  state.resources = [adapter.mint(employer, { quantityUnits: 10_000n * 10n ** 18n })];
  state.rosterRows = people;
  state.sampleCsv = rowsToCsv(people.map((row) => ({ ...row, payAddress: row.pay_address, amountText: row.amount })));
  sampleCsv = state.sampleCsv;
  await saveState(state);
}

const call = async (path, options = {}) => {
  const response = await fetch(`${started.url}${path}`, {
    headers: { "content-type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const type = response.headers.get("content-type") ?? "";
  return { status: response.status, body: type.includes("json") ? await response.json() : await response.text() };
};

test("health reports the AnomaPay mode", async () => {
  const { status, body } = await call("/api/health");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.ok(["sdk", "simulated"].includes(body.mode));
});

test("state exposes the desk without leaking private keys", { skip: adapter.mode !== "sdk" }, async () => {
  const { body } = await call("/api/state");
  assert.equal(body.employer.label, "Test Studio");
  assert.equal(body.roster.rows.length, 3);
  assert.equal(JSON.stringify(body).includes("privateKey"), false);
});

test("a bad roster is rejected row by row", { skip: adapter.mode !== "sdk" }, async () => {
  const badRows = [
    "ref,name,pay_address,amount,note",
    "T-1,A,not-an-address,10,",
    `T-2,B,${adapter.payAddress(adapter.newKeyring(ikm("c")))},-5,`,
  ].join("\n");
  const { body } = await call("/api/roster", {
    method: "POST",
    body: { csv: badRows },
  });
  assert.equal(body.roster.ok, false);
  assert.deepEqual(body.roster.errorRows.map((row) => row.ref).sort(), ["T-1", "T-2"], JSON.stringify(body.roster.errorRows));
  assert.match(body.roster.errorRows[1].issues[0], /not a decimal/);

  // put the good roster back for the run tests below
  await call("/api/roster", { method: "POST", body: { csv: sampleCsv } });
});

test("plan then run produces one signed batch and receipts", { skip: adapter.mode !== "sdk" }, async () => {
  const plan = await call("/api/plan", {
    method: "POST",
    body: { batchSize: 3, deposit: { amountText: "600", minutesAgo: 10 } },
  });
  assert.equal(plan.body.ok, true);
  assert.equal(plan.body.plan.length, 1);
  assert.ok(plan.body.leaks.some((leak) => leak.id === "deposit-exact" || leak.id === "deposit-close"));

  const run = await call("/api/runs", { method: "POST", body: { batchSize: 3, period: "2026-12" } });
  assert.equal(run.status, 201);
  assert.equal(run.body.run.batches.length, 1);
  assert.equal(run.body.run.batches[0].stats.created, 4);
  assert.equal(run.body.run.receiptIds.length, 3);

  const receipts = await call("/api/receipts");
  assert.equal(receipts.body.receipts.length, 3);
});

test("disclosure reveals exactly what was chosen and nothing else", { skip: adapter.mode !== "sdk" }, async () => {
  const receipts = await call("/api/receipts");
  const id = receipts.body.receipts[0].id;
  const shared = await call(`/api/receipts/${id}/disclose`, { method: "POST", body: { claims: ["amount"] } });
  assert.equal(shared.body.ok, true);
  assert.deepEqual(shared.body.disclosed, ["amount"]);

  const verified = await call("/api/verify", { method: "POST", body: { token: shared.body.token } });
  assert.equal(verified.body.ok, true);
  assert.deepEqual(verified.body.result.claims.map((claim) => claim.k), ["amount"]);

  const page = await call(shared.body.url);
  assert.equal(page.status, 200);
  assert.match(String(page.body), /Signed by the payer, on 1 claim/);
  assert.equal(String(page.body).includes("Test Studio"), false, "payer name was not disclosed");
});

test("a tampered disclosure is refused", { skip: adapter.mode !== "sdk" }, async () => {
  const receipts = await call("/api/receipts");
  const id = receipts.body.receipts[0].id;
  const shared = await call(`/api/receipts/${id}/disclose`, { method: "POST", body: { claims: ["amount"] } });
  const bundle = JSON.parse(Buffer.from(shared.body.token, "base64url").toString("utf8"));
  bundle.claims[0].value = "1,000,000 USDC";
  const tampered = Buffer.from(JSON.stringify(bundle), "utf8").toString("base64url");
  const verified = await call("/api/verify", { method: "POST", body: { token: tampered } });
  assert.equal(verified.body.ok, false);
});

test("unknown routes answer 404 as JSON", async () => {
  const { status, body } = await call("/api/nope");
  assert.equal(status, 404);
  assert.equal(body.ok, false);
});
