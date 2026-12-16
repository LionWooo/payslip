import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, rowsToCsv, validateRoster } from "../src/lib/roster.mjs";

const token = { symbol: "USDC", decimals: 18 };
const validatePayAddress = (address) => ({
  valid: /^addr-[a-z0-9]+$/.test(address),
  reason: "not an AnomaPay pay address",
});

const csv = [
  "ref,name,pay_address,amount,note",
  "A-1,Ada,addr-aaa,1200,core",
  'A-2,"Bo, Jr.",addr-bbb,950.5,"note, with comma"',
].join("\n");

test("parses a CSV with quoted cells and commas inside notes", () => {
  const rows = parseCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].name, "Bo, Jr.");
  assert.equal(rows[1].note, "note, with comma");
});

test("supports CRLF and a trailing newline", () => {
  const rows = parseCsv(csv.replace(/\n/g, "\r\n") + "\r\n");
  assert.equal(rows.length, 2);
});

test("requires ref, pay_address and amount columns", () => {
  assert.throws(() => parseCsv("name,amount\nAda,1"), /ref/);
});

test("valid roster sums to base units", () => {
  const result = validateRoster(parseCsv(csv), { token, validatePayAddress });
  assert.equal(result.ok, true);
  assert.equal(result.totalUnits, "2150500000000000000000");
});

test("catches duplicate refs, duplicate addresses, bad addresses and bad amounts", () => {
  const rows = [
    { ref: "A-1", name: "Ada", pay_address: "addr-aaa", amount: "10" },
    { ref: "A-1", name: "Duplicate ref", pay_address: "addr-bbb", amount: "10" },
    { ref: "A-3", name: "Same address", pay_address: "addr-aaa", amount: "10" },
    { ref: "A-4", name: "Bad address", pay_address: "nope", amount: "10" },
    { ref: "A-5", name: "Zero", pay_address: "addr-ccc", amount: "0" },
    { ref: "A-6", name: "Precision", pay_address: "addr-ddd", amount: "1.0000000000000000001" },
  ];
  const result = validateRoster(rows, { token, validatePayAddress });
  assert.equal(result.ok, false);
  assert.equal(result.errors, 5);
  const byRef = Object.fromEntries(result.errorRows.map((row) => [row.ref, row.issues[0]]));
  assert.match(byRef["A-1"], /also appears/);
  assert.match(byRef["A-3"], /same pay address/);
  assert.match(byRef["A-4"], /pay address rejected/);
  assert.match(byRef["A-5"], /zero/);
  assert.match(byRef["A-6"], /decimals/);
});

test("an empty roster is not ok", () => {
  const result = validateRoster([], { token, validatePayAddress });
  assert.equal(result.ok, false);
});

test("csv export round-trips through the parser", () => {
  const rows = validateRoster(parseCsv(csv), { token, validatePayAddress }).rows;
  const back = parseCsv(rowsToCsv(rows));
  assert.equal(back[1].name, "Bo, Jr.");
  assert.equal(back[1].note, "note, with comma");
});
