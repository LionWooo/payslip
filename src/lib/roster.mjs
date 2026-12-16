// Roster: the payroll sheet an operator already keeps, validated before money
// moves. Nothing here touches the network; the pay-address check is injected so
// the caller decides whether it is the SDK's real CRC-checked decoder or the
// structural fallback.
import { parseAmount, sumUnits } from "./amounts.mjs";

const COLUMNS = ["ref", "name", "pay_address", "amount", "note"];

export function parseCsv(text) {
  const rows = [];
  const lines = splitLines(String(text ?? ""));
  if (lines.length === 0) return rows;
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  for (const column of ["ref", "pay_address", "amount"]) {
    if (!header.includes(column)) throw new Error(`roster is missing the "${column}" column`);
  }
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "") continue;
    const cells = splitCsvLine(lines[i]);
    const row = {};
    header.forEach((key, index) => {
      row[key] = (cells[index] ?? "").trim();
    });
    rows.push(row);
  }
  return rows;
}

function splitLines(text) {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  return clean === "" ? [] : clean.split("\n");
}

function splitCsvLine(line) {
  const out = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      out.push(cell);
      cell = "";
    } else {
      cell += ch;
    }
  }
  out.push(cell);
  return out;
}

/**
 * @param {Array<Record<string, string>>} rawRows
 * @param {{token: {symbol: string, decimals: number}, validatePayAddress: (address: string) => {valid: boolean, reason?: string}}} options
 */
export function validateRoster(rawRows, { token, validatePayAddress }) {
  const rows = [];
  const seenRef = new Map();
  const seenAddress = new Map();

  for (const [index, raw] of rawRows.entries()) {
    const issues = [];
    const ref = String(raw.ref ?? "").trim();
    const name = String(raw.name ?? "").trim();
    const payAddress = String(raw.pay_address ?? raw.payAddress ?? "").trim();
    const amountText = String(raw.amount ?? "").trim();
    const note = String(raw.note ?? "").trim();

    if (!ref) issues.push("ref is empty");
    if (!name) issues.push("name is empty");
    if (note.length > 120) issues.push("note is longer than 120 characters");

    if (ref) {
      const first = seenRef.get(ref);
      if (first !== undefined) issues.push(`ref ${ref} also appears on row ${first + 1}`);
      else seenRef.set(ref, index);
    }

    if (!payAddress) {
      issues.push("pay address is empty");
    } else {
      const check = validatePayAddress(payAddress);
      if (!check.valid) issues.push(`pay address rejected: ${check.reason ?? "invalid"}`);
      const first = seenAddress.get(payAddress);
      if (first !== undefined) issues.push(`same pay address as row ${first + 1}`);
      else seenAddress.set(payAddress, index);
    }

    let amountUnits = 0n;
    if (!amountText) {
      issues.push("amount is empty");
    } else {
      try {
        amountUnits = parseAmount(amountText, token.decimals);
        if (amountUnits === 0n) issues.push("amount is zero");
      } catch (error) {
        issues.push(error.message);
      }
    }

    rows.push({
      index,
      ref,
      name,
      payAddress,
      amountText,
      amountUnits: amountUnits.toString(),
      note,
      status: issues.length === 0 ? "ok" : "error",
      issues,
    });
  }

  const errorRows = rows.filter((row) => row.status !== "ok");
  return {
    rows,
    columns: COLUMNS,
    token,
    ok: rows.length > 0 && errorRows.length === 0,
    errors: errorRows.length,
    totalUnits: sumUnits(rows.filter((row) => row.status === "ok")).toString(),
    errorRows: errorRows.map((row) => ({ ref: row.ref, row: row.index + 1, issues: row.issues })),
  };
}

export function rowsToCsv(rows) {
  const escape = (value) => {
    const text = String(value ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = COLUMNS.join(",");
  const body = rows.map((row) =>
    [row.ref, row.name, row.payAddress, row.amountText, row.note].map(escape).join(","),
  );
  return [header, ...body].join("\n");
}
