// Pure domain: Piper phoneme ids -> sanoTTS ids. Unpadded by construction.
// Piper interleaves PAD (0) between every phoneme; tiny_voice.js expects BOS ... EOS with NO pads.

export const PAD_ID = 0;
export const BOS_ID = 1;
export const EOS_ID = 2;

/** True if any id is the Piper PAD id (0) — the pad bug this library refuses to emit. */
export function hasPadIds(ids) {
  for (let i = 0; i < ids.length; i++) if (ids[i] === PAD_ID) return true;
  return false;
}

/**
 * Build the id array for one sentence from IPA and a Piper phoneme_id_map.
 * Unknown symbols are skipped (never mapped to PAD). Always unpadded: [BOS, ...phonemeIds, EOS].
 */
export function idsFromIpa(ipa, phonemeIdMap, { bos = true, eos = true } = {}) {
  if (!phonemeIdMap || typeof phonemeIdMap !== "object") throw new TypeError("s0-voice: phonemeIdMap is required");
  const s = String(ipa ?? "");
  const ids = [];
  const push = (mapped) => {
    if (Array.isArray(mapped)) {
      for (const id of mapped) if (id !== PAD_ID) ids.push(id);
    } else if (mapped && mapped !== PAD_ID) {
      ids.push(mapped);
    }
  };
  if (bos) ids.push(BOS_ID);
  // Longest match first: the Piper map keys diphthongs (aɪ, aʊ, ɔɪ, eɪ, oʊ) as single
  // multi-codepoint phonemes, and emitting them as one token is what the cartridge was trained on.
  for (let i = 0; i < s.length; ) {
    const pair = s.slice(i, i + 2);
    if (pair.length === 2 && phonemeIdMap[pair] !== undefined) {
      push(phonemeIdMap[pair]);
      i += 2;
      continue;
    }
    push(phonemeIdMap[s[i]]);
    i += 1;
  }
  if (eos) ids.push(EOS_ID);
  return ids;
}

/** Same, from a full Piper phoneme config object ({ phoneme_id_map }). */
export function idsFromPhonemeConfig(ipa, config, opts) {
  if (!config || !config.phoneme_id_map) throw new TypeError("s0-voice: phoneme config needs phoneme_id_map");
  return idsFromIpa(ipa, config.phoneme_id_map, opts);
}

/**
 * Validate a caller-supplied id array: integers, bounded, starts at BOS, ends at EOS, and no PAD ids.
 * Returns { ok, errors[] }.
 */
export function checkIds(ids, { maxVocab = 256 } = {}) {
  const errors = [];
  if (!Array.isArray(ids) && !(ids instanceof Int32Array) && !(ids instanceof Uint16Array)) {
    return { ok: false, errors: ["ids must be an array of integers"] };
  }
  if (ids.length < 3) errors.push(`need at least 3 ids (BOS, one phoneme, EOS), got ${ids.length}`);
  for (let i = 0; i < ids.length; i++) {
    const v = ids[i];
    if (!Number.isInteger(v)) errors.push(`id[${i}] is not an integer: ${v}`);
    else if (v === PAD_ID) errors.push(`id[${i}] is PAD (0) — interleaved Piper pads are not allowed`);
    else if (v < 0 || v >= maxVocab) errors.push(`id[${i}] out of vocab range: ${v}`);
  }
  if (ids[0] !== BOS_ID) errors.push(`first id must be BOS (${BOS_ID}), got ${ids[0]}`);
  if (ids[ids.length - 1] !== EOS_ID) errors.push(`last id must be EOS (${EOS_ID}), got ${ids[ids.length - 1]}`);
  return { ok: errors.length === 0, errors };
}
