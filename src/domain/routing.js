// Pure domain: the S0 / S1 / S2 voice routing contract.
// S0 = 53 KB cartridge synthesized locally (browser/edge/device): no GPU, $0, <50 ms first chunk target.
// S1 = cached S0 clip at the edge (pre-synthesized PCM, zero synthesis, $0) for repeat utterances.
// S2 = cloud neural TTS fallback (GPU, metered) for unsupported language/voice or quality requests.

import { EN_HFC_26K, getCartridge, hasCartridge } from "./cartridge.js";

export const TIERS = Object.freeze({
  S0: Object.freeze({
    id: "S0",
    name: "System 0 · local cartridge",
    gpuRequired: false,
    networkRequired: false,
    costUsdPer1kChars: 0,
    firstChunkTargetMs: 50,
    modelBytes: EN_HFC_26K.modelBytes,
    note: "53 KB en-hfc-26k synthesized in the browser, on the device, or in a Worker isolate. $0 marginal cost."
  }),
  S1: Object.freeze({
    id: "S1",
    name: "System 1 · cached S0 clip",
    gpuRequired: false,
    networkRequired: true,
    costUsdPer1kChars: 0,
    firstChunkTargetMs: 50,
    modelBytes: 0,
    note: "A previously synthesized S0 clip served from cache (HTTP Cache API / R2). Zero synthesis, $0."
  }),
  S2: Object.freeze({
    id: "S2",
    name: "System 2 · cloud neural TTS fallback",
    gpuRequired: true,
    networkRequired: true,
    costUsdPer1kChars: 15,
    firstChunkTargetMs: 400,
    modelBytes: 0,
    note: "Cloud neural TTS (metered, GPU). Used only when S0/S1 cannot serve the request."
  })
});

/** List price used for the S2 fallback estimate. Estimate only — not a verified invoice. */
export const S2_LIST_USD_PER_1K_CHARS = 15;

export function estimateS2CostUsd(chars) {
  const n = Math.max(0, Number(chars) || 0);
  return +(n / 1000 * S2_LIST_USD_PER_1K_CHARS).toFixed(6);
}

/**
 * Decide which tier serves a request. Deterministic, no I/O.
 *   text        the utterance (used for length / language heuristics only)
 *   voice       cartridge id, default en-hfc-26k
 *   language    BCP-47-ish tag, default "en"
 *   cached      true when an identical S0 clip is already cached at the edge (S1)
 *   quality     "fast" (default) | "neural" — "neural" asks for S2 explicitly
 *   offline     true when no network is available (forces S0 or S1)
 *   available   map of cartridge ids present locally, default: every registered cartridge
 */
export function planVoice({
  text = "",
  voice = EN_HFC_26K.id,
  language = "en",
  cached = false,
  quality = "fast",
  offline = false,
  available = null
} = {}) {
  const chars = String(text).length;
  const cart = hasCartridge(voice) ? getCartridge(voice) : null;
  const present = available ? !!available[voice] : !!cart;
  const langOk = !!cart && String(cart.language).toLowerCase() === String(language).toLowerCase().split("-")[0];

  let tier = "S2";
  let reason = "no local cartridge for this voice/language; falling back to cloud neural TTS";
  if (quality === "neural") {
    tier = "S2";
    reason = "caller requested neural quality";
  } else if (cart && present && langOk) {
    if (cached) {
      tier = "S1";
      reason = `cached S0 clip for ${cart.id}; zero synthesis`;
    } else {
      tier = "S0";
      reason = `${cart.id} cartridge present locally; synthesize with no GPU and no network`;
    }
  } else if (cached) {
    tier = "S1";
    reason = "cached S0 clip present even though the cartridge is not";
  }

  const s2Cost = estimateS2CostUsd(chars);
  return {
    schema: "s0-voice.plan.v1",
    tier,
    reason,
    voice: cart ? cart.id : voice,
    language,
    chars,
    cartridge: cart && (tier === "S0" || tier === "S1")
      ? { id: cart.id, modelBytes: cart.modelBytes, modelSha256: cart.modelSha256, sampleRate: cart.sampleRate, storedNumbers: cart.storedNumbers }
      : null,
    costUsd: tier === "S2" ? s2Cost : 0,
    s2FallbackCostUsd: s2Cost,
    gpuRequired: tier === "S2",
    networkRequired: tier !== "S0",
    firstChunkTargetMs: TIERS[tier].firstChunkTargetMs,
    offlineCapable: tier === "S0" || tier === "S1",
    fallback: tier === "S0" ? "S1" : tier === "S1" ? "S0" : null,
    tiers: Object.fromEntries(Object.values(TIERS).map((t) => [t.id, { ...t }]))
  };
}

/** Which tiers can serve this voice offline (no network at all)? */
export function offlineTiers(voice = EN_HFC_26K.id) {
  return hasCartridge(voice) ? ["S0", "S1"] : ["S1"];
}
