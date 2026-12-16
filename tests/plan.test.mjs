import test from "node:test";
import assert from "node:assert/strict";
import { buildPlan, chunk, findLeaks, planShapes } from "../src/lib/plan.mjs";

const token = { symbol: "USDC", decimals: 18 };

function row(ref, amountUnits) {
  return { ref, name: ref, amountUnits: String(amountUnits), amountText: String(amountUnits), status: "ok" };
}

const rows = [
  row("A", 1000n * 10n ** 18n),
  row("B", 1000n * 10n ** 18n),
  row("C", 2000n * 10n ** 18n),
  row("D", 3000n * 10n ** 18n),
];

test("chunk splits into batches and keeps order", () => {
  assert.deepEqual(
    chunk([1, 2, 3, 4, 5], 2).map((batch) => batch.length),
    [2, 2, 1],
  );
});

test("plan totals and proof time follow the batch size", () => {
  const plan = buildPlan(rows, 2, token);
  assert.equal(plan.length, 2);
  assert.equal(plan[0].size, 2);
  assert.equal(plan[0].totalDisplay, "2,000 USDC");
  assert.equal(plan[1].totalDisplay, "5,000 USDC");
  assert.equal(plan[0].proofSeconds, 60); // (2 receivers + 1 resource) * 20s
});

test("three shapes are offered with honest transaction counts", () => {
  const shapes = planShapes(rows, { chunkSize: 3 });
  assert.equal(shapes.length, 3);
  assert.equal(shapes[0].actions, 1);
  assert.equal(shapes[1].actions, 2);
  assert.equal(shapes[2].actions, 4);
  assert.equal(shapes[2].maxGroup, 1);
});

test("a full batch is reported as a public group", () => {
  const leaks = findLeaks({ rows, token, batchSize: 4 });
  const group = leaks.find((leak) => leak.id === "group-size");
  assert.equal(group.severity, "medium");
  assert.match(group.title, /4 people/);
});

test("deposit equal to the payout is a high-severity link", () => {
  const total = rows.reduce((sum, entry) => sum + BigInt(entry.amountUnits), 0n);
  const leaks = findLeaks({
    rows,
    token,
    batchSize: 2,
    deposit: { amountText: String(total / 10n ** 18n), minutesAgo: 15 },
  });
  const finding = leaks.find((leak) => leak.id === "deposit-exact");
  assert.equal(finding.severity, "high");
});

test("a deposit within 10% is flagged, a far one is not", () => {
  const close = findLeaks({ rows, token, batchSize: 2, deposit: { amountText: "6600", minutesAgo: 30 } });
  assert.ok(close.some((leak) => leak.id === "deposit-close"));
  const far = findLeaks({ rows, token, batchSize: 2, deposit: { amountText: "20000", minutesAgo: 30 } });
  assert.equal(far.some((leak) => leak.id.startsWith("deposit")), false);
});

test("a planned withdrawal that matches one person's pay is high severity", () => {
  const leaks = findLeaks({ rows, token, batchSize: 2, withdrawal: { amountText: "3000" } });
  const finding = leaks.find((leak) => leak.id === "withdrawal-matches-payee");
  assert.equal(finding.severity, "high");
  assert.match(finding.fix, /odd amount/);
});

test("an amount far above the median is called out", () => {
  const uneven = [
    row("A", 1000n * 10n ** 18n),
    row("B", 1000n * 10n ** 18n),
    row("C", 1000n * 10n ** 18n),
    row("D", 5000n * 10n ** 18n),
  ];
  const leaks = findLeaks({ rows: uneven, token, batchSize: 4 });
  const outlier = leaks.find((leak) => leak.id === "amount-outlier");
  assert.ok(outlier);
  assert.match(outlier.detail, /D/);
});

test("a repeated roster and total is flagged as a cadence", () => {
  const total = rows.reduce((sum, entry) => sum + BigInt(entry.amountUnits), 0n).toString();
  const leaks = findLeaks({
    rows,
    token,
    batchSize: 2,
    previousRuns: [{ refs: rows.map((entry) => entry.ref), totalUnits: total }],
  });
  assert.ok(leaks.some((leak) => leak.id === "cadence"));
});

test("findings are sorted by severity", () => {
  const leaks = findLeaks({ rows, token, batchSize: 4, withdrawal: { amountText: "3000" } });
  const ranks = leaks.map((leak) => ({ high: 3, medium: 2, low: 1, info: 0 })[leak.severity]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => b - a));
});
