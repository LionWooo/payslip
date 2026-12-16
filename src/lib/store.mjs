// State is a single JSON file. A payroll desk's own record of runs and
// receipts; the chain holds the money, this holds what the operator needs to
// answer questions later. Keys live in the same file because this is a
// self-hosted tool — the file is gitignored and the README says to keep it on
// the operator's machine.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function statePath() {
  return process.env.PAYSLIP_STATE ?? fileURLToPath(new URL("../../state/payslip.json", import.meta.url));
}

export function emptyState() {
  return {
    version: 1,
    employer: null,
    rosterRows: [],
    resources: [],
    runs: [],
    receipts: [],
    sequence: 0,
  };
}

export async function loadState() {
  const path = statePath();
  try {
    const text = await readFile(path, "utf8");
    return { ...emptyState(), ...JSON.parse(text) };
  } catch (error) {
    if (error.code === "ENOENT") return emptyState();
    throw error;
  }
}

export async function saveState(state) {
  const path = statePath();
  await mkdir(dirname(path), { recursive: true });
  // Resources carry bigint quantities; JSON has no bigint, so they land as
  // decimal strings. reviveResource() turns them back into bigint on the way in.
  await writeFile(
    path,
    JSON.stringify(state, (key, value) => (typeof value === "bigint" ? value.toString() : value), 2),
    "utf8",
  );
  return state;
}

export function nextId(state, prefix) {
  state.sequence = (state.sequence ?? 0) + 1;
  return `${prefix}-${String(state.sequence).padStart(4, "0")}`;
}
