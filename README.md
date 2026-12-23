# s0-voice

**A 53 KB voice that reads anything aloud on your own device, with no signal, account, or cost.**

Stop paying 300–800 ms of cloud TTS latency, an API key, and a GPU bill to say *“Build passed.”* `s0-voice` turns short reflex speech into a local function call: **under 25 ms first chunk, $0, works offline.**

- GitHub: https://github.com/acoyfellow/s0-voice
- Spore (live demo): https://spore.customer0.dev/acoyfellow/s0-voice
- Live: https://s0-voice.customer0.dev (installable; works offline after the first visit)

No registry and no namespace: clone the repo or open it on Spore. There is nothing to install.

## WHY

Agent stacks and PWAs speak short, repetitive, reflex messages all day — *“Build passed”*, *“Approval needed”*, *“Two alerts fired”*. Cloud neural TTS charges network latency, credentials, and GPU time for every one of those. s0-voice makes them arithmetic on 26,515 stored numbers:

| | s0-voice |
|---|---|
| cartridge | **53,254 B** `en-hfc-26k` (sanoTTS, MIT), SHA-256 verified |
| offline G2P | common words exact, every other word through a 37 KB letter-to-sound tree, both distilled from CMUdict — no espeak, no WASM, no network |
| first chunk | **< 25 ms warm** in Node (this run: `proof/last-gate.json`); in Chromium, press to first audio is about 25 ms the first time and 16 ms after, or about 100 ms with the CPU slowed 4× |
| size of the whole thing | 53 KB is the voice alone. With pronunciation and code, `s0-voice.js` is about 270 KB, or 150 KB gzipped |
| cost | **$0** marginal, no API key, no GPU |
| network | **none** — works in offline PWAs, airgapped labs, embedded Linux |
| constrained hardware | **30,240 B RAM arena**, 12.7× real time on a 1.5 GHz quad-core ARM64 |

## WHEN: S0 vs S2

Use S0 by default. Escalate to S2 only when the job is genuinely a System 2 job.

| dimension | **S0 · s0-voice** | **S2 · cloud neural TTS** |
|---|---|---|
| footprint | 53 KB cartridge + G2P, inlined | remote model, network stack, credentials |
| first chunk | **< 25 ms warm** | 300–800 ms network + queue |
| cost | **$0**, no API key | metered per character, GPU-backed |
| network | none — offline / airgapped | required |
| hardware | browser, Worker isolate, laptop CLI, constrained ARM64 (30 KB arena) | remote GPU |
| **use it for** | agent status readouts · coding-agent alerts · approval prompts · offline PWAs · airgapped and embedded devices · short reflex speech | long-form narration · unsupported languages · studio expressiveness |

`planVoice({ text, voice, language, cached, quality, offline })` returns the tier (`S0` / `S1` / `S2`), the reason, `costUsd`, `gpuRequired`, `networkRequired`, and the first-chunk target. S2's cost figure is a list-price estimate, not an invoice — no cloud TTS provider is wired in this repo.

| Tier | What serves it | GPU | Network | Cost | First chunk |
|---|---|---|---|---|---|
| **S0** | 53 KB `en-hfc-26k` cartridge synthesized locally (browser / CLI / device / Worker isolate) | no | no | **$0** | **< 50 ms** |
| **S1** | a previously synthesized S0 clip served from cache — zero synthesis | no | edge cache | **$0** | **< 50 ms** |
| **S2** | cloud neural TTS fallback (metered, GPU) — only when S0/S1 cannot serve | yes | yes | metered | ~400 ms |

## HOW: four drop-ins, zero package installs

### 1 · Browser / offline PWA

Save [`s0-voice.js`](https://s0-voice.customer0.dev/s0-voice.js) next to your page. It is one ES module with the voice inside, so it works offline.

```js
import { speak, stop } from "./s0-voice.js";

button.onclick = async () => {
  const { completed, unspoken } = await speak("Take 5 mg at 10:30 a.m.", {
    rate: 0.8,                       // 0.25 to 4, pitch unchanged
    warmth: 1,                       // 0 = clear (default), 1 = warmer
    onWord: (w) => highlight(w)      // { start, end } in your text; null when done
  });
};
```

Call `speak` from a click or key press: browsers block audio before that. `unspoken` lists words this English voice skipped.

To handle the audio yourself, use the pure library in `src/domain/`:

```js
for (const { samples, words } of speakStream(weights, text, phonemeConfig, { rate: 1 })) play(samples); // 24 kHz mono Float32
```

It works one sentence at a time, so a whole book starts as fast as one word. The first piece of each sentence carries `words`: `{ start, end, from, to }`, character range and seconds.

### 2 · Local CLI / agent hook

`bin/s0-voice.mjs` — zero dependencies, silent by default (never opens an audio device), writes a 24 kHz S16_LE mono WAV.

```sh
git clone https://github.com/acoyfellow/s0-voice
node s0-voice/bin/s0-voice.mjs "Build passed." --out build.wav

# stream straight to your speaker tool
echo "Approval needed." | node s0-voice/bin/s0-voice.mjs | aplay -f S16_LE -r 24000 -c 1

node s0-voice/bin/s0-voice.mjs "Slow and warm." --rate 0.7 --warm --out slow.wav
node s0-voice/bin/s0-voice.mjs --ipa "Two alerts fired."      # offline G2P only
node s0-voice/bin/s0-voice.mjs --ids "Two alerts fired."      # phoneme ids, no PAD 0
node s0-voice/bin/s0-voice.mjs --plan "Approval needed." --neural   # S2 route
node s0-voice/bin/s0-voice.mjs --verify                        # SHA-256 + parse
```

Hook it to any agent event (`onDone` → speak the sentence). No daemon, no service, no key.

### 3 · Agent MCP

`POST https://s0-voice.customer0.dev/mcp` — JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`).

| tool | what |
|---|---|
| `s0_voice_list` | registered cartridges + tiers |
| `s0_voice_verify` | byte length, SHA-256, and parse of a cartridge |
| `s0_voice_plan` | S0/S1/S2 routing plan for an utterance |
| `s0_voice_synth_stats` | **runs real synthesis** and returns measured first-chunk latency (cold + warm), samples, duration, peak, and the unpadded ids |

### 4 · Constrained Linux ARM64 C

`targets/arm64-linux/` — dependency-free `snt_tiny.c`, `snt_tiny.h`, `snt_tiny_cli.c`.

```sh
cd targets/arm64-linux
./build-aarch64.sh
./snt_tiny_aarch64 ../../src/cartridges/en-hfc-26k/tiny_f16.bin < ids.txt > out.pcm
```

Measured on constrained Linux ARM64 (1.5 GHz quad-core, 30 KB RAM arena): **1.92 s of speech in 151 ms = 12.7× real time**, arena 30,240 B. Receipt: `targets/arm64-linux/receipts/arm64-silent-e2e.json`.

## Measured (proof/gate.sh, Node on the gate host)

| Check | Result |
|---|---|
| Cartridge | `tiny_f16.bin`, **53,254 B**, SHA-256 `66976709…7b4e`, 26,515 stored numbers, 166 vocab |
| Integrity | `verifyCartridge()` accepts the real bytes, rejects a single flipped byte |
| Pronunciation | on 12,113 CMUdict words the tree never saw: 51.7% exactly right, 10.6% phone error (`proof/g2p-train.json`) |
| Intelligibility | a speech recognizer (Whisper base.en) mishears 10.9% of words in 40 neutral Harvard sentences, down from 16.0% in the last release; on 30 everyday sentences written to target known mistakes, 2.9%, down from 16.9% (`proof/listen.json`) |
| Phoneme ids | unpadded `BOS..EOS`, **zero PAD (0) tokens**; diphthongs (`aɪ aʊ ɔɪ eɪ oʊ`) map to single tokens |
| Synthesis | “Build passed. Approval needed. Two alerts fired.” → 56 ids → **84,992 samples = 3.541 s @ 24 kHz**, peak 0.268 |
| First chunk | `streamIds(firstChunkFrames: 4)` → 768 samples in **under 25 ms**, median of 7 (warm; exact number in `proof/last-gate.json`) |
| Cost | $0, no GPU, no network |
| CLI | `bin/s0-voice.mjs` writes a valid 24 kHz S16_LE mono WAV, deterministic, silent by default |
| ARM64 | 151 ms for 1.92 s (12.7× RT), 30,240 B arena |

Cold first-chunk on a fresh isolate includes JIT warmup — reported honestly by `s0_voice_synth_stats` as `firstChunkMsCold`.

## Library surface

Domain exports (`src/domain/index.js`, zero `node:` imports, zero I/O):
`parseBlob`, `synthesizeIds`, `streamIds`, `storedNumbers`, `sha256Hex`, `verifyCartridge`, `cartridgeDigest`, `registerCartridge`, `listCartridges`, `getCartridge`, `idsFromIpa`, `idsFromPhonemeConfig`, `textToIds`, `checkIds`, `hasPadIds`, `planVoice`, `offlineTiers`, `estimateS2CostUsd`, `speakStream`, `prepareSpeech`, `wordTimings`, `createFinish`, `speechTokens`, `splitSentences`, `englishToIpa`, `wordToIpa`, `LEXICON_SIZE`, `TIERS`, `createAckBank`, `DEFAULT_ACKS`, `DEFAULT_ACK_KEYS`, `createAudioPacketQueue`, `DEFAULT_FADE_SAMPLES`.

### Ack bank (mask S2 latency)

Pre-synthesize five short reflex acks at boot through the same S0 pipeline, then answer the user in a Map lookup while a slow cloud reply is still in flight:

```js
const bank = createAckBank((text) => synthesizeIds(weights, textToIds(text, cfg).ids)); // 5 synth calls at boot
bank.getAck("got_it"); // Float32Array PCM @ 24 kHz — 0 synth calls, < 1 ms (proven in node --test)
```

Keys: `got_it`, `checking`, `one_second`, `on_it`, `done`.

### Barge-in (click-free interrupt)

`createAudioPacketQueue({ maxPackets = 16, sampleRate = 24000 })` (16 for Mac/browser, 2 for low latency) queues `Float32Array` PCM packets, tracks played samples, and on user barge-in:

```js
q.interrupt(360); // 360 samples = 15 ms @ 24 kHz
```

drops every unplayed queued packet immediately (`queuedCount === 0`, `droppedPackets > 0`) and applies a linear 1.0 -> 0.0 gain ramp to the active packet's tail (last sample exactly 0.0) so there is no click or pop. The caller's buffer is never mutated.

### Multi-voice registry

The registry ships one verified cartridge (`en-hfc-26k`) and accepts more:

```js
registerCartridge({ id: "fr-hfc-26k", modelBytes: 53254, modelSha256: "<64 hex>", language: "fr" });
```

Nothing is trusted until `verifyCartridge({ id, bytes })` re-hashes the bytes and parses the blob.

## HTTP surface

| Route | What |
|---|---|
| `GET /` | the reader: type, paste, or share text to it; words light up as they are spoken; silent until you press Speak |
| `GET /s0-voice.js` | the library with the voice inside, one ES module |
| `GET /manifest.webmanifest`, `/sw.js` | installable offline app |
| `GET /llms.txt` | machine-readable summary |
| `GET /status.json` | honest proven vs not-proven claims |
| `GET /cartridges/en-hfc-26k/tiny_f16.bin` | the 53 KB cartridge (`x-s0-sha256` header) |
| `GET /cartridges/en-hfc-26k/meta.json` | cartridge manifest |
| `POST /api/plan` | S0/S1/S2 plan for an utterance |
| `POST /api/verify` | SHA-256 + parse of the bundled cartridge |
| `POST /mcp` | JSON-RPC 2.0: `initialize`, `tools/list`, `tools/call` |

## Verify and deploy

```sh
git clone https://github.com/acoyfellow/s0-voice
cd s0-voice
bash proof/gate.sh          # domain purity, measurements, node --test — exit 0 only if all pass
node scripts/build.mjs      # rebuild index.html + generated modules (needs bun for the IIFE)
wrangler deploy             # your account: set account_id + routes in wrangler.jsonc
```

## Where s0-voice fits

| System | Tool | Role |
|---|---|---|
| **S0 voice** | **s0-voice** | 53 KB zero-GPU TTS cartridge + offline G2P + S0/S1/S2 routing |
| **S0 runtime (upstream)** | [r36s-voice](https://github.com/acoyfellow/r36s-voice) | the original 53 KB sanoTTS CLI + hardware harness this packages |
| **S0 testbench** | [maxwell](https://github.com/acoyfellow/maxwell) | counterfactual physics testbench for sub-1 KB S0 gatekeepers |
| **S0 compile** | [coi](https://github.com/acoyfellow/coi) | compile repetitive LLM calls into zero-token artifacts |

## License

MIT. The `en-hfc-26k` cartridge and the sanoTTS runtime (`tiny_voice.js`, `nano_dsp.js`, `nano_front.js`, `nano_piper_voice.js`, `piper_front.js`) come from Ampixa Labs' sanoTTS (MIT), vendored via [r36s-voice](https://github.com/acoyfellow/r36s-voice). The lexicon and letter-to-sound tree are distilled from [CMUdict](https://github.com/cmusphinx/cmudict), Copyright (C) 1993-2015 Carnegie Mellon University (BSD-style license); `scripts/train-g2p.mjs` rebuilds them.
