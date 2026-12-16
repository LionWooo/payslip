// The AnomaPay seam.
//
// Payslip does not re-implement AnomaPay. It calls the official SDK
// (@anomaorg/anoma-app-sdk) to create resources and to build the exact
// `Parameters` payload that the AnomaPay backend proves and submits:
//
//   TransferBuilder.init(logicKey)        loads the ARM wasm
//   client.createMintResources(...)       employer's shielded resources
//   new ParametersDraftResolver(...)      one action, N receivers, change back
//   new PayloadBuilder(resolved)
//        .withAuthorization(privateKey)   signs the action tree
//        .build()                         → Parameters
//
// Two modes, and the mode is always reported to the UI:
//   sdk        — real SDK, real resource math, real signatures over the action
//   simulated  — SDK not installed (or asked to stay offline): deterministic
//                stand-in with the same shape. Never labelled as a real payload.
//
// The demo runs in sdk mode with synthetic employer resources: the payload is
// genuine, the balance behind it is not chain-funded, and nothing is submitted.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { commitmentOf } from "./canonical.mjs";

const SDK_PACKAGE = "@anomaorg/anoma-app-sdk";

let sdkModule = null;
let wasmShimInstalled = false;

/**
 * Node's fetch refuses file:// URLs, and the SDK's wasm loader fetches its own
 * bundle by URL. In a browser that works; under Node we serve the bytes from
 * disk instead. Nothing about the SDK's behaviour changes.
 */
function installWasmFetchShim() {
  if (wasmShimInstalled || typeof globalThis.fetch !== "function") return;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    if (url.startsWith("file:")) {
      const bytes = await readFile(fileURLToPath(url));
      return new Response(bytes, { status: 200, headers: { "content-type": "application/wasm" } });
    }
    return realFetch(input, init);
  };
  wasmShimInstalled = true;
}

async function loadSdk() {
  if (sdkModule) return sdkModule;
  installWasmFetchShim();
  sdkModule = await import(SDK_PACKAGE);
  return sdkModule;
}

export async function loadChains() {
  const path = fileURLToPath(new URL("../../config/chains.json", import.meta.url));
  return JSON.parse(await readFile(path, "utf8"));
}

export function serializeResource(resource) {
  return { ...resource, quantity: String(resource.quantity) };
}

export function reviveResource(resource) {
  return { ...resource, quantity: BigInt(resource.quantity) };
}

export class AnomaPayAdapter {
  constructor({ sdk = null, chain, logicKey, mode }) {
    this.sdk = sdk;
    this.chain = chain;
    this.logicKey = logicKey;
    this.mode = mode;
    this.builder = null;
  }

  static async create({ chainId = 56, mode = process.env.PAYSLIP_ANOMAPAY ?? "auto" } = {}) {
    const chains = await loadChains();
    const chain = Object.values(chains.chains).find((entry) => entry.chainId === Number(chainId));
    if (!chain) throw new Error(`unknown chain id ${chainId}`);

    if (mode === "simulated") return new AnomaPayAdapter({ chain, mode: "simulated", logicKey: null });

    try {
      const sdk = await loadSdk();
      const logicKey = (process.env.ANOMAPAY_TRANSFER_LOGIC_KEY ?? sdk.LEGACY_TRANSFER_LOGIC_REF).replace(/^0x/, "");
      const adapter = new AnomaPayAdapter({ sdk, chain, logicKey, mode: "sdk" });
      adapter.builder = await sdk.TransferBuilder.init(logicKey);
      return adapter;
    } catch (error) {
      if (mode === "sdk") throw error;
      return new AnomaPayAdapter({ chain, mode: "simulated", logicKey: null, sdkError: error.message });
    }
  }

  get token() {
    return this.chain.tokens[0];
  }

  get chainConfig() {
    return {
      chainId: this.chain.chainId,
      enabled: true,
      testnet: Boolean(this.chain.testnet),
      protocolAdapterAddress: this.chain.protocolAdapterAddress,
      transferLogicVerifyingKey: this.logicKey ?? "0".repeat(64),
      forwarderAddress: this.chain.forwarderAddress,
      percentageFee: this.chain.percentageFee ?? 0,
      baseFee: this.chain.baseFee ?? 0,
      resourceFee: this.chain.resourceFee ?? 0,
      genericCallForwarderAddress: this.chain.genericCallForwarderAddress,
      genericCallLogicVerifyingKey: this.chain.genericCallLogicVerifyingKey ?? "0".repeat(64),
      network: this.chain.network,
      tokens: this.chain.tokens,
    };
  }

  /** Real SDK decoder (base58 + CRC) when available, structural check otherwise. */
  validatePayAddress(address) {
    const text = String(address ?? "").trim();
    if (this.mode === "sdk") {
      const valid = this.sdk.isValidPayAddress(text);
      return { valid, reason: valid ? null : "not a valid AnomaPay pay address (checksum failed)" };
    }
    if (text.length < 100 || text.length > 400) return { valid: false, reason: "pay address has the wrong length" };
    if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(text)) return { valid: false, reason: "pay address has characters base58 cannot contain" };
    return { valid: true, reason: null, unverified: true };
  }

  newKeyring(ikm) {
    if (this.mode !== "sdk") {
      throw new Error("keyring generation needs the SDK; install dependencies or run with PAYSLIP_ANOMAPAY=sdk");
    }
    if (ikm) return this.sdk.createUserKeyringFromIkm(ikm);
    return this.sdk.createUserKeyring();
  }

  keyringToJson(keyring) {
    return this.sdk.toUserKeyringJson(keyring);
  }

  keyringFromJson(json) {
    return this.sdk.fromUserKeyringJson(json);
  }

  payAddress(keyring) {
    return this.sdk.getPayAddressFromKeyring(keyring);
  }

  /**
   * A shielded resource the way a deposit would create it. Used by the demo to
   * give the employer a balance without touching a chain.
   */
  mint(keyring, { quantityUnits, fromEvmAddress = "0x000000000000000000000000000000000000dEaD" }) {
    const token = this.token;
    const minted = this.builder.client.createMintResources({
      userAddress: fromEvmAddress,
      forwarderAddress: this.chain.forwarderAddress,
      token: token.address,
      quantity: BigInt(quantityUnits),
      keyring,
    });
    const encoded = minted.createdResource.encode();
    return serializeResource({
      ...encoded,
      chainId: this.chain.chainId,
      network: this.chain.network,
      erc20TokenAddress: token.address,
      forwarder: this.chain.forwarderAddress,
    });
  }

  /**
   * One action, many receivers. This is the whole privacy story of a payroll
   * run: the SDK selects the employer's resources, creates one output resource
   * per payee encrypted to their pay address, and sends the remainder back as
   * change — in a single transaction the backend can prove.
   */
  buildBatch({ keyring, resources, receivers, token = this.token }) {
    if (receivers.length === 0) throw new Error("a batch needs at least one receiver");

    if (this.mode !== "sdk") {
      return this.#simulateBatch({ keyring, resources, receivers, token });
    }

    const resolver = new this.sdk.ParametersDraftResolver(
      this.builder,
      this.sdk.getUserPublicKeysFromKeyring(keyring),
      keyring.nullifierKeyPair.nk,
      this.chainConfig,
    );

    for (const receiver of receivers) {
      const check = this.validatePayAddress(receiver.payAddress);
      if (!check.valid) throw new Error(`receiver ${receiver.ref}: ${check.reason}`);
      resolver.addReceiver({
        type: "AnomaAddress",
        userPublicKeys: this.sdk.decodePayAddress(receiver.payAddress),
        quantity: BigInt(receiver.amountUnits),
        token,
      });
    }

    const resolved = resolver.build(resources.map(reviveResource));
    const parameters = new this.sdk.PayloadBuilder(resolved)
      .withAuthorization(keyring.authorityKeyPair.privateKey)
      .build();

    const consumed = parameters.resources.filter((entry) => entry.consumed).length;
    const created = parameters.resources.filter((entry) => entry.created).length;

    return {
      mode: "sdk",
      parameters,
      digest: commitmentOf(parameters),
      stats: {
        resources: parameters.resources.length,
        consumed,
        created,
        receivers: receivers.length,
        changeResources: created - receivers.length,
        proofSeconds: (receivers.length + 1) * 20,
      },
      logicKey: this.logicKey,
    };
  }

  #simulateBatch({ receivers, token }) {
    // Shape-identical stand-in so the API, receipts and UI can run without the
    // SDK. Marked simulated everywhere it surfaces.
    const resources = [
      { consumed: { resource: { note: "simulated consumed resource" }, nullifierKey: "simulated", witnessData: {} } },
      ...receivers.map((receiver) => ({
        created: {
          resource: { quantity: String(receiver.amountUnits), valueRef: `sim:${receiver.ref}` },
          witnessData: {},
        },
      })),
      { created: { resource: { note: "simulated change" }, witnessData: {} } },
    ];
    const parameters = { resources, simulated: true, token: token.symbol };
    return {
      mode: "simulated",
      parameters,
      digest: commitmentOf(parameters),
      stats: {
        resources: resources.length,
        consumed: 1,
        created: resources.length - 1,
        receivers: receivers.length,
        changeResources: 1,
        proofSeconds: (receivers.length + 1) * 20,
      },
      logicKey: null,
    };
  }
}
