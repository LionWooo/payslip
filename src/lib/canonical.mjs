// Deterministic serialization. Everything that gets hashed or signed in Payslip
// goes through here first, so the same data always produces the same bytes on
// any machine (key order, number format, unicode all pinned).
import { createHash } from "node:crypto";

export function canonical(value) {
  return JSON.stringify(sortValue(value));
}

function sortValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return { __bytes: Buffer.from(value).toString("base64") };
  if (Array.isArray(value)) return value.map(sortValue);
  if (typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortValue(value[key]);
    return out;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("non-finite number in canonical value");
    return value;
  }
  return value;
}

export function sha256Hex(input) {
  return createHash("sha256").update(input).digest("hex");
}

export function commitmentOf(value) {
  return sha256Hex(canonical(value));
}
