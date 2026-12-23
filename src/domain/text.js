// Pure domain: English text -> sanoTTS phoneme ids in one call.
// Offline G2P (lexicon + letter-to-sound tree distilled from CMUdict) + longest-match Piper id mapping.
// Zero Node built-ins, zero network, zero WASM: the same code runs in a browser, a Worker
// isolate, a Node CLI, and the 53 KB cartridge tests.

import { englishToIpa } from "./g2p.js";
import { idsFromIpa } from "./phonemes.js";

/** Accept either a full Piper phoneme config ({ phoneme_id_map }) or a bare id map. */
function idMapOf(configOrMap) {
  if (!configOrMap || typeof configOrMap !== "object") {
    throw new TypeError("s0-voice: textToIds needs a phoneme config ({ phoneme_id_map }) or an id map");
  }
  return configOrMap.phoneme_id_map && typeof configOrMap.phoneme_id_map === "object"
    ? configOrMap.phoneme_id_map
    : configOrMap;
}

/**
 * English text -> { ipa, ids }. Ids are unpadded BOS..EOS with zero PAD (0) tokens.
 *   textToIds("Build passed.", phonemeConfig)
 */
export function textToIds(text, configOrMap, opts = {}) {
  const ipa = englishToIpa(String(text ?? ""));
  const ids = idsFromIpa(ipa, idMapOf(configOrMap), opts);
  return { ipa, ids };
}

export { englishToIpa };
