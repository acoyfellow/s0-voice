# s0-voice

**System 0 Voice — a 53 KB zero-GPU TTS cartridge for the edge and the browser.**

Open source. **You deploy the Worker to your own Cloudflare account** — it is not a hosted service.
Live demo (Spore): https://spore.customer0.dev/apps/acoyfellow/s0-voice/
Worker target: https://s0-voice.customer0.dev (deploy with `npx wrangler deploy`; not deployed by this repo)

`s0-voice` packages Ampixa Labs' 53 KB `sanoTTS` runtime (`en-hfc-26k`, MIT) as a composable library plus a Cloudflare Worker / Spore app: a pure `src/domain/` with no Node built-ins, a multi-voice cartridge registry with SHA-256 integrity, an honest S0/S1/S2 routing contract, and an MCP surface any agent can call.

**Live now:** the demo is served by Spore at https://spore.customer0.dev/apps/acoyfellow/s0-voice/ (headless Chromium rendered it and the page parsed the 53,254 B cartridge). The Worker target `s0-voice.customer0.dev` is not deployed.

> Status: experimental, 0.1. `status.json` lists exactly what is proven and what is not.

## The routing contract

| Tier | What serves it | GPU | Network | Cost | First chunk |
|---|---|---|---|---|---|
| **S0** | 53 KB `en-hfc-26k` cartridge synthesized locally (browser / device / Worker isolate) | no | no | **$0** | **< 50 ms** |
| **S1** | a previously synthesized S0 clip served from cache — zero synthesis | no | edge cache | **$0** | **< 50 ms** |
| **S2** | cloud neural TTS fallback (metered, GPU) — only when S0/S1 cannot serve | yes | yes | metered | ~400 ms |

`planVoice({ text, voice, language, cached, quality, offline })` returns the tier, the reason, `costUsd`, `gpuRequired`, `networkRequired`, and the first-chunk target. S2's cost figure is a list-price estimate, not an invoice — no cloud TTS provider is wired in this repo.

## Measured (proof/gate.sh, Node v22 on this host)

| Check | Result |
|---|---|
| Cartridge | `tiny_f16.bin`, **53,254 B**, SHA-256 `66976709…7b4e`, 26,515 stored numbers, 166 vocab |
| Integrity | `verifyCartridge()` accepts the real bytes, rejects a single flipped byte |
| Phoneme ids | unpadded `BOS..EOS`, **zero PAD (0) tokens**; a padded variant would render 41,216 samples instead of 26,880 |
| Synthesis | `hello world` (`həlˈoʊ wˈɜːld`) → **26,880 samples = 1.120 s @ 24 kHz**, peak 0.208 |
| First chunk | `streamIds(firstChunkFrames: 4)` → 768 samples in **~3 ms** median of 7 (warm; 3.16–3.4 ms across runs — exact number in `proof/last-gate.json`) |
| Cost | $0, no GPU, no network |
| Gate | **29/29 checks, exit 0** |

Cold first-chunk on a fresh isolate is ~60 ms (JIT warmup) — reported honestly by `s0_voice_synth_stats` as `firstChunkMsCold`.

## Library

```js
import { parseBlob, streamIds, verifyCartridge, planVoice, idsFromIpa } from "s0-voice";

const ok = await verifyCartridge({ id: "en-hfc-26k", bytes: cartridgeBytes }); // SHA-256 + real parse
const weights = parseBlob(cartridgeBytes);
const ids = idsFromIpa("həlˈoʊ wˈɜːld", phonemeConfig.phoneme_id_map);          // unpadded BOS..EOS
for (const chunk of streamIds(weights, ids, { firstChunkFrames: 4 })) play(chunk); // 24 kHz mono Float32
const plan = planVoice({ text, language: "en" });                              // S0 / S1 / S2
```

Domain exports: `parseBlob`, `synthesizeIds`, `streamIds`, `storedNumbers`, `sha256Hex`, `verifyCartridge`, `cartridgeDigest`, `registerCartridge`, `listCartridges`, `getCartridge`, `idsFromIpa`, `idsFromPhonemeConfig`, `checkIds`, `hasPadIds`, `planVoice`, `offlineTiers`, `estimateS2CostUsd`, `englishToIpa`, `TIERS`.

### Multi-voice registry

The registry ships one verified cartridge (`en-hfc-26k`) and accepts more:

```js
registerCartridge({ id: "fr-hfc-26k", modelBytes: 53254, modelSha256: "<64 hex>", language: "fr" });
```

Nothing is trusted until `verifyCartridge({ id, bytes })` re-hashes the bytes and parses the blob.

## HTTP surface

| Route | What |
|---|---|
| `GET /` | self-contained demo: obsidian `#0a0a0a`, Field Cyan `#38bdf8`, Obel Mono, cartridge + bundle inlined, **silent until you press Speak** |
| `GET /llms.txt` | machine-readable summary |
| `GET /status.json` | honest proven vs not-proven claims |
| `GET /cartridges/en-hfc-26k/tiny_f16.bin` | the 53 KB cartridge (`x-s0-sha256` header) |
| `GET /cartridges/en-hfc-26k/meta.json` | cartridge manifest |
| `POST /api/plan` | S0/S1/S2 plan for an utterance |
| `POST /api/verify` | SHA-256 + parse of the bundled cartridge |
| `POST /mcp` | JSON-RPC 2.0: `initialize`, `tools/list`, `tools/call` |

## MCP tools (`POST /mcp`)

- `s0_voice_list` — registered cartridges + tiers
- `s0_voice_verify` — byte length, SHA-256, and parse of a cartridge (bundled or supplied as base64)
- `s0_voice_plan` — S0/S1/S2 routing plan for an utterance
- `s0_voice_synth_stats` — **runs real synthesis** and returns measured first-chunk latency (cold + warm), samples, duration, peak, and the unpadded ids

## Verify and deploy

```sh
git clone https://github.com/acoyfellow/s0-voice
cd s0-voice
bash proof/gate.sh          # 29/29 checks, exit 0
node scripts/build.mjs      # rebuild index.html + generated modules (needs bun)
npx wrangler deploy         # your account: set account_id + routes in wrangler.jsonc
```

## Where s0-voice fits

| System | Tool | Role |
|---|---|---|
| **S0 voice** | **s0-voice** | 53 KB zero-GPU TTS cartridge + S0/S1/S2 routing |
| **S0 runtime** | [r36s-voice](https://github.com/acoyfellow/r36s-voice) | the original 53 KB sanoTTS CLI + R36S HUD this packages |
| **S0 testbench** | [maxwell](https://github.com/acoyfellow/maxwell) | counterfactual physics testbench for sub-1 KB S0 gatekeepers |
| **S0 compile** | [coi](https://github.com/acoyfellow/coi) | compile repetitive LLM calls into zero-token artifacts |

## License

MIT. The `en-hfc-26k` cartridge and the sanoTTS runtime (`tiny_voice.js`, `nano_dsp.js`, `nano_front.js`, `nano_piper_voice.js`, `piper_front.js`) come from Ampixa Labs' sanoTTS (MIT), vendored via [r36s-voice](https://github.com/acoyfellow/r36s-voice).
