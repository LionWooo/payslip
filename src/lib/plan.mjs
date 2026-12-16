// Plan: how a roster becomes one or more shielded transactions, and what each
// shape publishes that the operator may not expect.
//
// Everything here follows from AnomaPay's own privacy boundaries
// (https://docs.anoma.net/anoma-pay-privacy-guarantees):
//   hidden  — sender, receiver and amount of a shielded transfer
//   visible — deposits and withdrawals (the EVM address touching the forwarder)
//             and, for every transaction, its timing and how many resources it
//             carries
// So a batch of 20 is not "20 private payments"; it is one public event that
// contains 21 resources, tied to one moment in time.

import { displayAmount, parseAmount } from "./amounts.mjs";

export const PROOF_SECONDS_PER_RESOURCE_PAIR = 20;

export function chunk(rows, size) {
  const batches = [];
  for (let i = 0; i < rows.length; i += size) batches.push(rows.slice(i, i + size));
  return batches;
}

/**
 * Three shapes an operator can choose between, priced in the two currencies
 * this tool actually measures: public transactions and proof seconds.
 */
export function planShapes(rows, { chunkSize = 8 } = {}) {
  const count = rows.length;
  if (count === 0) return [];
  const shapes = [
    {
      id: "batch",
      label: "One transaction for everyone",
      batchSize: Math.max(count, 1),
      actions: 1,
      maxGroup: count,
      detail:
        "One proof, one fee, one public event. The event contains one created resource per person, so the batch size is public even though the amounts are not.",
    },
    {
      id: "chunked",
      label: `Chunks of ${chunkSize}`,
      batchSize: chunkSize,
      actions: Math.ceil(count / chunkSize),
      maxGroup: Math.min(chunkSize, count),
      detail:
        "Smaller groups, a few public events. Each event reveals less about who is paid together, at the cost of more proving sessions and more timestamps.",
    },
    {
      id: "single",
      label: "One payment at a time",
      batchSize: 1,
      actions: count,
      maxGroup: 1,
      detail:
        "No group is ever visible. Every payment becomes its own public event, which is a lot of metadata for a payroll day.",
    },
  ];
  return shapes.map((shape) => ({
    ...shape,
    proofSeconds: shape.maxGroup * PROOF_SECONDS_PER_RESOURCE_PAIR + PROOF_SECONDS_PER_RESOURCE_PAIR,
    // Change-back is created when the selected resource is larger than the sum.
    resourcesPerAction: shape.maxGroup + 2,
  }));
}

/** Split into batches and describe each one for the run page. */
export function buildPlan(rows, batchSize, token) {
  const usable = rows.filter((row) => row.status === "ok");
  const batches = chunk(usable, Math.max(1, Number(batchSize) || 1));
  return batches.map((batchRows, index) => {
    const total = batchRows.reduce((sum, row) => sum + BigInt(row.amountUnits), 0n);
    return {
      index,
      label: `Batch ${index + 1}/${batches.length}`,
      size: batchRows.length,
      refs: batchRows.map((row) => row.ref),
      totalUnits: total.toString(),
      totalDisplay: displayAmount(total, token),
      proofSeconds: (batchRows.length + 1) * PROOF_SECONDS_PER_RESOURCE_PAIR,
    };
  });
}

/**
 * Leak checks run before anything is signed.
 *
 * @param {{rows: Array, token: object, batchSize: number, deposit?: {amountText?: string, minutesAgo?: number}, withdrawal?: {amountText?: string}, previousRuns?: Array}} input
 */
export function findLeaks({ rows, token, batchSize, deposit, withdrawal, previousRuns = [] }) {
  const usable = rows.filter((row) => row.status === "ok");
  const findings = [];
  if (usable.length === 0) return findings;

  const total = usable.reduce((sum, row) => sum + BigInt(row.amountUnits), 0n);

  findings.push(groupFinding(usable, batchSize));
  findings.push(...amountFingerprints(usable, token));
  if (deposit?.amountText) findings.push(...depositLink(deposit, total, token, batchSize));
  if (withdrawal?.amountText) findings.push(...withdrawalLink(withdrawal, total, token, usable));
  if (previousRuns.length > 0) findings.push(historyFinding(previousRuns, usable, total));

  return findings.filter(Boolean).sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
}

function severityRank(severity) {
  return { high: 3, medium: 2, low: 1, info: 0 }[severity] ?? 0;
}

function groupFinding(rows, batchSize) {
  const size = Math.max(1, Number(batchSize) || 1);
  if (rows.length <= 1) {
    return {
      id: "group-size",
      severity: "info",
      title: "One payment, one event",
      detail: "A single payment publishes its own transaction and nothing about a group.",
      fix: null,
    };
  }
  if (size >= rows.length) {
    return {
      id: "group-size",
      severity: "medium",
      title: `The batch itself is public: ${rows.length} people paid at once`,
      detail:
        `AnomaPay hides the amounts and who received them, but not the transaction. ` +
        `One transaction carrying ${rows.length + 1} resources tells an observer the size of your team and the minute you paid it.`,
      fix: `Pay in chunks of 8 or fewer if team size is sensitive; each chunk is still private per person.`,
    };
  }
  return {
    id: "group-size",
    severity: "low",
    title: `Groups of ${size}`,
    detail: `Each chunk publishes ${size + 1} resources in one event. Group membership is visible; identities and amounts are not.`,
    fix: null,
  };
}

function amountFingerprints(rows, token) {
  const findings = [];
  const byAmount = new Map();
  for (const row of rows) {
    const key = row.amountUnits;
    byAmount.set(key, (byAmount.get(key) ?? 0) + 1);
  }

  const unique = rows.filter((row) => byAmount.get(row.amountUnits) === 1);
  const amounts = rows.map((row) => Number(BigInt(row.amountUnits))).sort((a, b) => a - b);
  const median = amounts[Math.floor(amounts.length / 2)] ?? 0;

  const outliers = unique.filter((row) => {
    const value = Number(BigInt(row.amountUnits));
    return median > 0 && value >= median * 1.5;
  });
  if (outliers.length > 0) {
    findings.push({
      id: "amount-outlier",
      severity: "low",
      title: `${outliers.length} payment(s) stand out by amount`,
      detail:
        `Amounts are encrypted, but a single payment far above the rest is the classic fingerprint: ` +
        `anyone who learns one amount can guess whose it is. ` +
        `${outliers.map((row) => row.ref).slice(0, 4).join(", ")} differ from the rest.`,
      fix: "Split a large payment into two runs, or ask the payee to receive it in two parts.",
    });
  }

  const round = rows.filter((row) => /0{2,}$/.test(String(row.amountText).replace(/[.,\s]/g, "")));
  if (round.length === rows.length && rows.length > 3) {
    findings.push({
      id: "round-amounts",
      severity: "info",
      title: "Every amount is a round salary",
      detail: "Round numbers are easy to match against a leaked payslip or an invoice. This is unavoidable for fixed salaries — just know it.",
      fix: null,
    });
  }
  return findings;
}

function depositLink(deposit, total, token, batchSize) {
  const findings = [];
  const depositUnits = parseAmount(deposit.amountText, token.decimals);
  const delta = depositUnits > total ? depositUnits - total : total - depositUnits;
  const relative = total === 0n ? 1 : Number(delta) / Number(total);
  const minutes = Number(deposit.minutesAgo ?? 0);

  if (relative <= 0.01) {
    findings.push({
      id: "deposit-exact",
      severity: minutes <= 120 ? "high" : "medium",
      title: "Your deposit equals this payout",
      detail:
        `The deposit of ${deposit.amountText} ${token.symbol} is public — amount, wallet and timestamp. ` +
        `A payout of the same size ${minutes <= 120 ? `${minutes} minutes later` : "later"} is one subtraction away from being linked to that wallet.`,
      fix: "Shield a different amount than you pay (deposit more, keep change shielded), or wait a day between deposit and payout.",
    });
  } else if (relative <= 0.1) {
    findings.push({
      id: "deposit-close",
      severity: minutes <= 120 ? "medium" : "low",
      title: "Deposit is within 10% of the payout",
      detail: `A ${Math.round(relative * 100)}% difference still narrows the search if someone knows the deposit wallet.`,
      fix: "Round the deposit up and keep the remainder shielded for the next run.",
    });
  }
  return findings;
}

function withdrawalLink(withdrawal, total, token, rows) {
  // withdrawal is the *unshield* that happens after the run: amount is public.
  const findings = [];
  let units;
  try {
    units = parseAmount(withdrawal.amountText, token.decimals);
  } catch {
    return findings;
  }
  for (const row of rows) {
    const amount = BigInt(row.amountUnits);
    if (amount === units) {
      findings.push({
        id: "withdrawal-matches-payee",
        severity: "high",
        title: "A withdrawal you plan matches one person's pay",
        detail:
          `Unshielding ${withdrawal.amountText} ${token.symbol} publishes that amount and the wallet receiving it. ` +
          `It equals what ${row.ref} is paid, so a single deposit-and-withdraw pair identifies that person's salary.`,
        fix: "Change the withdrawal amount (odd amount), or leave it shielded and pay the person separately.",
      });
      break;
    }
  }
  return findings;
}

function historyFinding(previousRuns, rows, total) {
  const last = previousRuns[0];
  if (!last) return null;
  const sameRoster = last.refs?.length === rows.length;
  const sameTotal = last.totalUnits === total.toString();
  if (!sameRoster || !sameTotal) return null;
  return {
    id: "cadence",
    severity: "low",
    title: "Same roster, same total as your last run",
    detail:
      "A monthly payout of an identical total is a calendar. Anyone who can see two runs will expect the third — schedule the day, not the amount.",
    fix: "Vary the run day, or split one person out of each run.",
  };
}
