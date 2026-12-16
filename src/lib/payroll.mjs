// A payroll day, end to end: roster in, signed action trees out, receipts for
// the people who were paid.

import { displayAmount, formatAmount } from "./amounts.mjs";
import { commitmentOf } from "./canonical.mjs";
import { buildPlan, findLeaks } from "./plan.mjs";
import { issueReceipt } from "./receipts.mjs";
import { nextId } from "./store.mjs";

export function employerView(state) {
  const balance = (state.resources ?? []).reduce((sum, resource) => sum + BigInt(resource.quantity), 0n);
  return state.employer
    ? {
        label: state.employer.label,
        payAddress: state.employer.payAddress,
        receiptKey: state.employer.receiptPublicKeyFingerprint,
        shieldedResources: state.resources.length,
        shieldedUnits: balance.toString(),
      }
    : null;
}

/**
 * @param {{state: object, adapter: object, rows: Array, batchSize: number, period: string, deposit?: object, withdrawal?: object}} input
 */
export async function createRun({ state, adapter, rows, batchSize, period, deposit, withdrawal }) {
  if (!state.employer) throw new Error("no employer set up — run the seed script first");
  const usable = rows.filter((row) => row.status === "ok");
  if (usable.length === 0) throw new Error("roster has no valid rows");
  if (usable.length !== rows.length) {
    throw new Error(`${rows.length - usable.length} roster row(s) still have errors — fix them before paying`);
  }

  const token = adapter.token;
  const keyring = adapter.keyringFromJson(state.employer.keyring);
  let available = state.resources.map((resource) => resource);
  const plan = buildPlan(usable, batchSize, token);
  const leaks = findLeaks({
    rows: usable,
    token,
    batchSize,
    deposit,
    withdrawal,
    previousRuns: state.runs,
  });

  const runId = nextId(state, "run");
  const createdAt = new Date().toISOString();
  const batches = [];

  for (const [index, batch] of plan.entries()) {
    const batchRows = usable.filter((row) => batch.refs.includes(row.ref));
    const built = adapter.buildBatch({
      keyring,
      resources: available,
      receivers: batchRows.map((row) => ({
        ref: row.ref,
        payAddress: row.payAddress,
        amountUnits: row.amountUnits,
      })),
      token,
    });
    // Whatever the SDK decided to send back as change becomes the balance the
    // next batch spends. Recomputing it here (instead of assuming "input minus
    // total") keeps the demo honest when a run needs several resources.
    available = changeResourcesFrom(built.parameters, adapter);
    batches.push({
      index,
      refs: batch.refs,
      size: batch.size,
      totalUnits: batch.totalUnits,
      totalDisplay: batch.totalDisplay,
      digest: built.digest,
      mode: built.mode,
      stats: built.stats,
      logicKey: built.logicKey ?? null,
      // Kept so the operator can inspect or re-submit the exact payload. Real
      // payloads are large; the demo keeps them in state, a live desk would put
      // them on the operator's own storage.
      parameters: built.parameters,
    });
  }

  const runCommitment = commitmentOf(batches.map((batch) => ({ index: batch.index, digest: batch.digest })));
  const receipts = [];
  for (const batch of batches) {
    const batchRows = usable.filter((row) => batch.refs.includes(row.ref));
    for (const row of batchRows) {
      const receiptId = nextId(state, "rcpt");
      const bundle = issueReceipt({
        employerKeys: {
          publicKey: state.employer.receiptPublicKey,
          privateKey: state.employer.receiptPrivateKey,
        },
        receiptId,
        runId,
        runCommitment,
        claims: {
          payer: state.employer.label,
          payee: row.name,
          amount: displayAmount(row.amountUnits, token),
          period,
          paid_at: createdAt.slice(0, 10),
          run: runCommitment,
        },
      });
      const receipt = {
        id: receiptId,
        runId,
        ref: row.ref,
        name: row.name,
        payAddress: row.payAddress,
        amountDisplay: displayAmount(row.amountUnits, token),
        bundle,
      };
      state.receipts.push(receipt);
      receipts.push(receipt);
    }
  }

  const run = {
    id: runId,
    period,
    createdAt,
    mode: batches[0]?.mode ?? "simulated",
    chain: adapter.chain.name,
    token: { symbol: token.symbol, decimals: token.decimals, address: token.address },
    batchSize: Number(batchSize),
    runCommitment,
    batches: batches.map(({ parameters, ...rest }) => ({
      ...rest,
      parameters,
    })),
    totals: {
      people: usable.length,
      units: batches.reduce((sum, batch) => sum + BigInt(batch.totalUnits), 0n).toString(),
      display: displayAmount(
        batches.reduce((sum, batch) => sum + BigInt(batch.totalUnits), 0n),
        token,
      ),
    },
    leaks,
    receiptIds: receipts.map((receipt) => receipt.id),
  };

  state.runs.unshift(run);
  state.resources = available;
  return run;
}

/**
 * The outputs of an action that belong to the employer: same valueRef as the
 * consumed resource (authority of the sender), not the receivers' pay addresses.
 */
export function changeResourcesFrom(parameters, adapter) {
  if (!parameters?.resources) return [];
  const consumed = parameters.resources.find((entry) => entry.consumed)?.consumed?.resource;
  if (!consumed) return [];
  return parameters.resources
    .filter((entry) => entry.created?.resource && entry.created.resource.valueRef === consumed.valueRef)
    .map((entry) => ({
      ...entry.created.resource,
      chainId: adapter.chain.chainId,
      network: adapter.chain.network,
      erc20TokenAddress: adapter.token.address,
      forwarder: adapter.chain.forwarderAddress,
    }));
}
