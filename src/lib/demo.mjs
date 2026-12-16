// The demo desk. One employer, 22 invented people, a synthetic shielded balance
// and receipts keys. Pay addresses are real AnomaPay addresses derived from fixed
// seeds, so the demo is reproducible and nobody can be paid by accident.

import { createHash } from "node:crypto";
import { emptyState } from "./store.mjs";
import { createEmployerKeys, fingerprint } from "./receipts.mjs";
import { rowsToCsv } from "./roster.mjs";

export const EMPLOYER_LABEL = "Northwind Studio";
export const SHIELDED_BALANCE = "75000";

export const PEOPLE = [
  ["NW-101", "Amara Osei", "3,250", "design retainer"],
  ["NW-102", "Tomas Lindqvist", "2,400", "frontend"],
  ["NW-103", "Priya Raman", "2,400", "backend"],
  ["NW-104", "Kenji Sato", "2,750", "infra"],
  ["NW-105", "Lucia Fernández", "1,950.5", "content"],
  ["NW-106", "Noah Bergström", "2,100", "support"],
  ["NW-107", "Ifeoma Nwosu", "1,875", "qa"],
  ["NW-108", "Mateo Rossi", "2,200", "mobile"],
  ["NW-109", "Hana Kovač", "1,650", "research"],
  ["NW-110", "Dmitri Volkov", "2,950", "data"],
  ["NW-111", "Sara Haddad", "2,050", "ops"],
  ["NW-112", "Liam O'Connor", "2,300", "growth"],
  ["NW-113", "Yara Costa", "1,720", "community"],
  ["NW-114", "Wei Zhang", "3,100", "protocol"],
  ["NW-115", "Ana Sousa", "1,900", "docs"],
  ["NW-116", "Omar Farouk", "2,150", "security"],
  ["NW-117", "Mila Petrović", "1,800", "design"],
  ["NW-118", "Jonas Weber", "2,500", "backend"],
  ["NW-119", "Nadia Rahimi", "2,650", "product"],
  ["NW-120", "Ethan Park", "2,050", "analytics"],
  ["NW-121", "Chiara Bianchi", "1,975", "support"],
  ["NW-122", "Kwame Mensah", "2,800", "partnerships"],
];

export function ikmFor(label) {
  return createHash("sha256").update(`payslip-demo:${label}`).digest();
}

export function buildDemoState(adapter) {
  if (adapter.mode !== "sdk") {
    throw new Error("the demo desk needs the AnomaPay SDK: run `npm install` first");
  }
  const keyring = adapter.newKeyring(ikmFor("employer"));
  const token = adapter.token;
  const balanceUnits = BigInt(SHIELDED_BALANCE) * 10n ** BigInt(token.decimals);
  const resource = adapter.mint(keyring, { quantityUnits: balanceUnits });

  const rows = PEOPLE.map(([ref, name, amount, note]) => ({
    ref,
    name,
    pay_address: adapter.payAddress(adapter.newKeyring(ikmFor(ref))),
    amount,
    note,
  }));

  const receiptKeys = createEmployerKeys();
  const state = emptyState();
  state.employer = {
    label: EMPLOYER_LABEL,
    payAddress: adapter.payAddress(keyring),
    keyring: adapter.keyringToJson(keyring),
    receiptPublicKey: receiptKeys.publicKey,
    receiptPrivateKey: receiptKeys.privateKey,
    receiptPublicKeyFingerprint: fingerprint(receiptKeys.publicKey),
  };
  state.resources = [resource];
  state.rosterRows = rows;
  state.sampleCsv = rowsToCsv(
    rows.map((row) => ({ ...row, payAddress: row.pay_address, amountText: row.amount })),
  );
  return state;
}
