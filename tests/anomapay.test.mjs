import test from "node:test";
import assert from "node:assert/strict";
import { AnomaPayAdapter, reviveResource, serializeResource } from "../src/lib/anomapay.mjs";
import { changeResourcesFrom } from "../src/lib/payroll.mjs";
import { commitmentOf } from "../src/lib/canonical.mjs";

const adapter = await AnomaPayAdapter.create({ chainId: 56, mode: process.env.PAYSLIP_ANOMAPAY ?? "sdk" });
const sdkAvailable = adapter.mode === "sdk";

test("chain config comes from Anoma's published BSC deployments", () => {
  assert.equal(adapter.chain.chainId, 56);
  assert.equal(adapter.chain.forwarderAddress, "0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607");
  assert.equal(adapter.chain.protocolAdapterAddress, "0x96F77C57a9fD3C3bD9fa249dEd3D81335BFD053b");
  // BSC bridged USDC uses 18 decimals — the bug this project guards against.
  assert.equal(adapter.token.decimals, 18);
});

test("pay addresses validate with the SDK decoder", { skip: !sdkAvailable }, () => {
  const keyring = adapter.newKeyring(new Uint8Array(32).fill(7));
  const address = adapter.payAddress(keyring);
  assert.equal(adapter.validatePayAddress(address).valid, true);
  assert.equal(adapter.validatePayAddress(address.slice(0, -1) + "1").valid, false);
  assert.equal(adapter.validatePayAddress("0x1234").valid, false);
});

test("one action carries every receiver plus a change resource", { skip: !sdkAvailable }, () => {
  const employer = adapter.newKeyring(new Uint8Array(32).fill(1));
  const resource = adapter.mint(employer, { quantityUnits: 1_000n * 10n ** 18n });
  const receivers = [11, 12, 13].map((seed) => {
    const person = adapter.newKeyring(new Uint8Array(32).fill(seed));
    return { ref: `P-${seed}`, payAddress: adapter.payAddress(person), amountUnits: String(100n * 10n ** 18n) };
  });

  const built = adapter.buildBatch({ keyring: employer, resources: [resource], receivers });
  assert.equal(built.mode, "sdk");
  assert.equal(built.stats.receivers, 3);
  assert.equal(built.stats.consumed, 1);
  assert.equal(built.stats.created, 4, "3 receivers + 1 change");
  assert.equal(built.stats.resources, 5);
  assert.equal(built.stats.proofSeconds, 80);
  assert.match(built.digest, /^[0-9a-f]{64}$/);

  // Every receiver output is bound to a different payee key, and exactly one
  // output returns to the sender's own authority (the change).
  const consumed = built.parameters.resources.find((entry) => entry.consumed).consumed.resource;
  const created = built.parameters.resources.filter((entry) => entry.created).map((entry) => entry.created.resource);
  const backToSender = created.filter((resource) => resource.valueRef === consumed.valueRef);
  assert.equal(backToSender.length, 1);
  assert.equal(new Set(created.map((resource) => resource.valueRef)).size, 4);

  const change = changeResourcesFrom(built.parameters, adapter);
  assert.equal(change.length, 1);
  assert.equal(BigInt(change[0].quantity), 700n * 10n ** 18n);
  assert.equal(change[0].erc20TokenAddress, adapter.token.address);
});

test("the built payload hashes to a stable commitment", { skip: !sdkAvailable }, () => {
  const employer = adapter.newKeyring(new Uint8Array(32).fill(2));
  const resource = adapter.mint(employer, { quantityUnits: 500n * 10n ** 18n });
  const person = adapter.newKeyring(new Uint8Array(32).fill(21));
  const receivers = [{ ref: "P-21", payAddress: adapter.payAddress(person), amountUnits: String(50n * 10n ** 18n) }];
  const built = adapter.buildBatch({ keyring: employer, resources: [resource], receivers });
  assert.equal(built.digest, commitmentOf(built.parameters));
});

test("a batch larger than the shielded balance is refused", { skip: !sdkAvailable }, () => {
  const employer = adapter.newKeyring(new Uint8Array(32).fill(3));
  const resource = adapter.mint(employer, { quantityUnits: 100n * 10n ** 18n });
  const person = adapter.newKeyring(new Uint8Array(32).fill(31));
  assert.throws(() =>
    adapter.buildBatch({
      keyring: employer,
      resources: [resource],
      receivers: [{ ref: "P-31", payAddress: adapter.payAddress(person), amountUnits: String(200n * 10n ** 18n) }],
    }),
  );
});

test("resources survive JSON as strings and come back as bigint", { skip: !sdkAvailable }, () => {
  const employer = adapter.newKeyring(new Uint8Array(32).fill(4));
  const resource = adapter.mint(employer, { quantityUnits: 10n ** 18n });
  const roundTripped = reviveResource(JSON.parse(JSON.stringify(serializeResource(resource))));
  assert.equal(typeof roundTripped.quantity, "bigint");
  assert.equal(roundTripped.quantity, 10n ** 18n);
});

test("simulated mode never claims to be a real payload", async () => {
  const sim = await AnomaPayAdapter.create({ chainId: 56, mode: "simulated" });
  assert.equal(sim.mode, "simulated");
  const built = sim.buildBatch({
    keyring: null,
    resources: [],
    receivers: [{ ref: "P-1", payAddress: "x".repeat(140), amountUnits: "1000" }],
  });
  assert.equal(built.mode, "simulated");
  assert.equal(built.parameters.simulated, true);
  assert.equal(built.stats.receivers, 1);
});
