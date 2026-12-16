// Money is bigint base units, never a float.
//
// The trap this module exists for: on BNB Smart Chain the bridged USDC and USDT
// contracts use 18 decimals, not the 6 that people expect from USDC elsewhere.
// Reading the wrong decimals off by 10^12 moves real money, so the token
// registry carries `decimals` and every conversion in Payslip takes it as an
// argument.

const GROUP = /\B(?=(\d{3})+(?!\d))/g;

export function parseAmount(input, decimals) {
  const raw = String(input ?? "").trim().replace(/,/g, "").replace(/_/g, "");
  if (raw === "") throw new Error("amount is empty");
  if (!/^\d*(\.\d*)?$/.test(raw)) throw new Error(`amount is not a decimal number: ${input}`);
  const [whole = "", fracRaw = ""] = raw.split(".");
  if (whole === "" && fracRaw === "") throw new Error("amount is empty");
  const frac = fracRaw.replace(/0+$/, "");
  if (frac.length > decimals) {
    throw new Error(`amount has ${frac.length} decimals, token uses ${decimals}`);
  }
  const units = BigInt(`${whole || "0"}${frac.padEnd(decimals, "0")}`);
  if (units < 0n) throw new Error("amount is negative");
  return units;
}

export function formatAmount(units, decimals) {
  const value = BigInt(units);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const divisor = 10n ** BigInt(decimals);
  const whole = abs / divisor;
  const frac = abs % divisor;
  let text = whole.toString();
  if (frac > 0n) {
    text += "." + frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  }
  return (negative ? "-" : "") + text;
}

/** Human display: "12,340.5 USDC". */
export function displayAmount(units, token) {
  const text = formatAmount(units, token.decimals);
  const [whole, frac] = text.split(".");
  const grouped = whole.replace(GROUP, ",");
  return frac ? `${grouped}.${frac} ${token.symbol}` : `${grouped} ${token.symbol}`;
}

export function sumUnits(rows, key = "amountUnits") {
  return rows.reduce((total, row) => total + BigInt(row[key]), 0n);
}

/**
 * How many decimal places a human amount actually carries. Used by the leak
 * checks: a payout of 2,000.00 looks like a round salary to anyone reading the
 * batch size, while 1,987.43 does not.
 */
export function decimalPlaces(input) {
  const raw = String(input ?? "").trim().replace(/,/g, "");
  if (!raw.includes(".")) return 0;
  return raw.split(".")[1].replace(/0+$/, "").length;
}
