# AnomaPay integration notes

Everything here was checked against Anoma's own sources on 2026-12-16. Where the
published docs and the published package disagree, the package wins — and the
difference is written down, because it is the kind of thing that costs a weekend.

Sources:

- Transfers / SDK usage — <https://docs.anoma.net/transfers>, <https://docs.anoma.net/sdk-overview>
- Privacy guarantees (what is visible) — <https://docs.anoma.net/anoma-pay-privacy-guarantees>
- Trust model — <https://docs.anoma.net/anoma-pay-trust-model>
- Contract deployments — <https://explorer.anoma.net/contracts>
- Package — `@anomaorg/anoma-app-sdk@2.0.1` (`anoma/anoma-app-sdk`)

## What Payslip actually calls

```js
const sdk = await import("@anomaorg/anoma-app-sdk");

const builder = await sdk.TransferBuilder.init(logicKey);            // loads ARM wasm
const minted  = builder.client.createMintResources({ … });            // shielded resource
const encoded = minted.createdResource.encode();                     // + chain metadata

const resolver = new sdk.ParametersDraftResolver(
  builder,
  sdk.getUserPublicKeysFromKeyring(keyring),
  keyring.nullifierKeyPair.nk,
  chainConfig,                                                       // SupportedChainConfig
);
resolver.addReceiver({                                               // one per payee
  type: "AnomaAddress",
  userPublicKeys: sdk.decodePayAddress(receiver.payAddress),
  quantity: BigInt(receiver.amountUnits),
  token: USDC,
});

const resolved   = resolver.build(resources);                        // selects + changes back
const parameters = new sdk.PayloadBuilder(resolved)
  .withAuthorization(keyring.authorityKeyPair.privateKey)            // signs the action tree
  .build();                                                          // → the backend's payload
```

`parameters` is the object the AnomaPay backend proves and submits: one consumed
resource, one created resource per payee, one created change resource. A
three-payee batch is five resources — asserted in `tests/anomapay.test.mjs` and
printed on the run screen.

## Where 2.0.1 differs from the docs

| Docs say | 2.0.1 actually does |
| --- | --- |
| `TransferBuilder.init()` | `init(transferLogicVerifyingKey)` — a 64-hex string, no `0x`. Without it: *"Instantiate this class using `await TransferLogic.init()`"*. |
| `new ParametersDraftResolver(builder, keyring)` | `(builder, senderPublicKeys, senderNullifierKey, chainConfig)`. |
| `resolver.build(resources, forwarderAddress)` | `resolver.build(resources)` — the forwarder comes from the chain config. |
| `allSupportedChains` from the SDK | Not exported in 2.0.1. The app must supply `SupportedChainConfig`, including `forwarderAddress`, `protocolAdapterAddress`, fees and the token registry. |
| `TransferBackendClient`, `IndexerClient` from `@anomaorg/anoma-app-sdk` | The published package exports only `.` and `./primitives`; the HTTP clients are not in 2.0.1, so Payslip does not pretend to submit. |
| `initWasm()` / wasm auto-load | The wasm loader `fetch()`es its own bundle by URL; under Node a `file://` fetch must be served from disk (`installWasmFetchShim`), which is what the adapter does. |

## Chain config provenance

`config/chains.json` (BNB Smart Chain, chainId 56) carries:

| Field | Value | Source |
| --- | --- | --- |
| `forwarderAddress` (ERC20 forwarder v2, production) | `0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607` | explorer.anoma.net/contracts |
| `genericCallForwarderAddress` | `0xd6809e7FEE86A353986ddDa268D081559B722Bcc` | same |
| `protocolAdapterAddress` | `0x96F77C57a9fD3C3bD9fa249dEd3D81335BFD053b` | same |
| `permit2Address` | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | AnomaPay docs (Permit2 canonical) |
| USDC | `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d`, **18 decimals** | BNB Chain bridged USDC |
| USDT | `0x55d398326f99059fF775485246999027B3197955`, **18 decimals** | BNB Chain bridged USDT |
| `transferLogicVerifyingKey` | SDK `LEGACY_TRANSFER_LOGIC_REF`, overridable | SDK 2.0.1 export |

The logic key is the one value Payslip does not discover for you: the transfer
logic digest is published per deployment, and 2.0.1 exposes only the legacy one.
When Anoma publishes the current digest, set it and nothing else changes:

```bash
ANOMAPAY_TRANSFER_LOGIC_KEY=<64 hex chars> npm start
```

## Going live (not wired in the demo)

1. Open <https://anomapay.app>, connect a wallet, deposit USDC on BNB Chain.
   The deposit is a public event — that is exactly what the leak check prices.
2. Export the keyring and the shielded resources (the AnomaPay app keeps them
   client-side) into `state/payslip.json`'s `employer.keyring` / `resources`.
3. Replace the demo `label`; keep the receipt keypair.
4. Build the run — same code path, `mode: "sdk"`.
5. Submit each batch's `parameters` to the proving service, then poll the
   transaction status until `Proven`, exactly as the docs describe. Payslip keeps
   every payload under `runs[].batches[].parameters`, so submission is a loop,
   not a rewrite.

Two things to add before a real payroll: a fee estimate per batch (the chain
config carries the fee fields) and an idempotency guard so a double click cannot
submit the same action twice.

## What a reviewer can verify without funds

```bash
npm install
npm test                     # SDK-mode tests build real payloads offline
node scripts/verify.mjs      # 23 checks: roster, leaks, run, receipts, tamper
node -e "…"                  # or: open the app and read the payload on the Run screen
```

Everything except the proof and the transfer is executed locally: resource
creation, resource selection, change computation, action-tree signing, receipt
signing and verification.
