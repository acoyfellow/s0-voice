// MCP (JSON-RPC 2.0 over POST /mcp) for s0-voice.
// Tools: s0_voice_list, s0_voice_verify, s0_voice_plan, s0_voice_synth_stats.

import {
  parseBlob,
  streamIds,
  verifyCartridge,
  planVoice,
  listCartridges,
  getCartridge,
  hasCartridge,
  idsFromPhonemeConfig,
  idsFromIpa,
  textToIds,
  checkIds,
  hasPadIds,
  englishToIpa,
  TIERS,
  EN_HFC_26K,
  SAMPLE_RATE
} from "./domain/index.js";
import { CARTRIDGE_ID, MODEL_B64, MODEL_SHA256, MODEL_BYTES, PHONEME_CONFIG } from "./generated/cartridge.js";
import { META } from "./generated/meta.js";

/** base64 -> Uint8Array (Workers and Node >= 16 both expose atob). */
export function decodeBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cachedBytes = null;
/** The bundled cartridge bytes, decoded once per isolate. */
export function cartridgeBytes() {
  if (!cachedBytes) cachedBytes = decodeBase64(MODEL_B64);
  return cachedBytes;
}

export const MCP_TOOLS = [
  {
    name: "s0_voice_list",
    description: "List the registered 53 KB voice cartridges (id, byte size, SHA-256, sample rate, stored numbers, license) and the S0/S1/S2 routing tiers.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "s0_voice_verify",
    description: "Verify a voice cartridge: byte length, SHA-256, and a real parse of the sanoTTS blob. Defaults to the bundled en-hfc-26k cartridge; pass bytesBase64 + expectedSha256 to check another one.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Cartridge id, default en-hfc-26k" },
        bytesBase64: { type: "string", description: "Optional base64 cartridge bytes to verify instead of the bundled one" },
        expectedSha256: { type: "string", description: "Optional 64-hex SHA-256 to verify against" }
      }
    }
  },
  {
    name: "s0_voice_plan",
    description: "Return the S0/S1/S2 routing plan for an utterance: which tier serves it, whether a GPU or network is needed, the $ cost, and the first-chunk target.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Utterance to plan for (length drives the S2 cost estimate)" },
        voice: { type: "string", description: "Cartridge id, default en-hfc-26k" },
        language: { type: "string", description: "Language tag, default en" },
        cached: { type: "boolean", description: "True when an identical S0 clip is already cached (selects S1)" },
        quality: { type: "string", enum: ["fast", "neural"], description: "neural forces the S2 fallback" },
        offline: { type: "boolean", description: "No network available" }
      }
    }
  },
  {
    name: "s0_voice_synth_stats",
    description: "Run real synthesis in this isolate with the 53 KB en-hfc-26k cartridge and return measured stats: first-chunk latency (cold and warm), sample count, duration, peak amplitude, and the unpadded phoneme ids.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "English text -> offline G2P -> IPA" },
        ipa: { type: "string", description: "IPA directly; overrides text" },
        ids: { type: "array", items: { type: "number" }, description: "Raw sanoTTS phoneme ids (BOS..EOS, no PAD 0); overrides text/ipa" },
        lengthScale: { type: "number", description: "Duration scale, default 1.0" },
        seed: { type: "number", description: "Noise seed, default 7" }
      }
    }
  }
];

function resolveIds(args = {}) {
  if (Array.isArray(args.ids)) return { ids: args.ids.slice(), ipa: null };
  if (typeof args.ipa === "string" && args.ipa.length) {
    return { ids: idsFromPhonemeConfig(args.ipa, PHONEME_CONFIG), ipa: args.ipa };
  }
  // Offline English G2P (lexicon + letter-to-sound tree) -> unpadded ids.
  return textToIds(String(args.text ?? "Hello from System Zero."), PHONEME_CONFIG);
}

/** Real synthesis + measured latency. Not a stub: it parses the cartridge and streams PCM. */
export function synthStats(args = {}) {
  const voice = String(args.voice || CARTRIDGE_ID);
  if (!hasCartridge(voice)) throw new Error(`unknown voice cartridge: ${voice}`);
  const bytes = cartridgeBytes();
  const { ids, ipa } = resolveIds(args);
  const chk = checkIds(ids);
  if (!chk.ok) throw new Error(`invalid phoneme ids: ${chk.errors.join("; ")}`);
  const lengthScale = Number.isFinite(args.lengthScale) ? Number(args.lengthScale) : 1.0;
  const seed = Number.isFinite(args.seed) ? Number(args.seed) : 7;
  const opts = { lengthScale, seed, firstChunkFrames: 4, chunkFrames: 128 };

  const t0 = performance.now();
  const weights = parseBlob(bytes);
  const parseMs = performance.now() - t0;

  // cold: the first streamIds() call in this isolate (includes JIT warmup)
  const c0 = performance.now();
  const itCold = streamIds(weights, ids, opts);
  const firstCold = itCold.next();
  const firstChunkMsCold = performance.now() - c0;
  let samples = firstCold.done ? 0 : firstCold.value.length;
  let firstChunkSamples = samples;
  let peak = 0;
  if (!firstCold.done) for (let i = 0; i < firstCold.value.length; i++) peak = Math.max(peak, Math.abs(firstCold.value[i]));
  for (let r = itCold.next(); !r.done; r = itCold.next()) {
    samples += r.value.length;
    for (let i = 0; i < r.value.length; i++) peak = Math.max(peak, Math.abs(r.value[i]));
  }
  const coldMs = performance.now() - c0;

  // warm: repeat the first chunk three times and take the median
  const warm = [];
  for (let k = 0; k < 3; k++) {
    const w0 = performance.now();
    const it = streamIds(weights, ids, opts);
    const first = it.next();
    warm.push(performance.now() - w0);
    for (let r = it.next(); !r.done; r = it.next());
  }
  warm.sort((a, b) => a - b);
  const firstChunkMsWarm = warm[1];

  // Cloudflare Workers freeze the clock while code runs, so elapsed time there is always 0. Say "not measured".
  const clockWorks = coldMs > 0;
  const ms = (v) => (clockWorks ? +v.toFixed(2) : null);

  return {
    ok: true,
    tier: "S0",
    voice,
    modelBytes: MODEL_BYTES,
    modelSha256: MODEL_SHA256,
    ipa,
    ids,
    idCount: ids.length,
    padFree: !hasPadIds(ids),
    sampleRate: SAMPLE_RATE,
    firstChunkSamples,
    firstChunkMsCold: ms(firstChunkMsCold),
    firstChunkMsWarm: ms(firstChunkMsWarm),
    firstChunkMsWarmSamples: warm.map(ms),
    parseMs: ms(parseMs),
    synthMs: ms(coldMs),
    timing: clockWorks ? "measured" : "not measured: this host freezes its clock during execution",
    samples,
    durationSec: +(samples / SAMPLE_RATE).toFixed(3),
    peak: +peak.toFixed(4),
    costUsd: 0,
    gpuRequired: false,
    networkRequired: false
  };
}

export async function handleMcpCall(name, args = {}) {
  if (name === "s0_voice_list") {
    return {
      schema: "s0-voice.list.v1",
      cartridges: listCartridges(),
      bundled: getCartridge(CARTRIDGE_ID),
      tiers: Object.values(TIERS).map((t) => ({ ...t }))
    };
  }
  if (name === "s0_voice_verify") {
    const id = String(args.id || CARTRIDGE_ID);
    const bytes = typeof args.bytesBase64 === "string" && args.bytesBase64.length ? decodeBase64(args.bytesBase64) : cartridgeBytes();
    const res = await verifyCartridge({ id, bytes, expectedSha256: args.expectedSha256 || null });
    return { ...res, bundled: !(typeof args.bytesBase64 === "string" && args.bytesBase64.length) };
  }
  if (name === "s0_voice_plan") return planVoice(args);
  if (name === "s0_voice_synth_stats") return synthStats(args);
  throw new Error(`Unknown MCP tool: ${name}`);
}

export { META, MODEL_BYTES, MODEL_SHA256, CARTRIDGE_ID, PHONEME_CONFIG, EN_HFC_26K };
