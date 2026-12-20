// Browser IIFE entry: exposes the s0-voice domain on globalThis.S0Voice.
// Bundled by scripts/build.mjs into src/generated/s0-voice.iife.js (no network, no imports at runtime).
import { parse_blob, synthesize_ids, stream_ids, stored_numbers, sha256Hex } from "../domain/tiny_voice.js";
import { idsFromIpa, idsFromPhonemeConfig, checkIds, hasPadIds, BOS_ID, EOS_ID } from "../domain/phonemes.js";
import { EN_HFC_26K, listCartridges, getCartridge, verifyCartridge } from "../domain/cartridge.js";
import { TIERS, planVoice, estimateS2CostUsd } from "../domain/routing.js";
import { englishToIpa, wordToIpa, ipaForText, LEXICON_SIZE } from "../domain/g2p.js";
import { textToIds } from "../domain/text.js";

globalThis.S0Voice = {
  parseBlob: parse_blob,
  synthesizeIds: synthesize_ids,
  streamIds: stream_ids,
  storedNumbers: stored_numbers,
  sha256Hex,
  idsFromIpa,
  idsFromPhonemeConfig,
  textToIds,
  checkIds,
  hasPadIds,
  BOS_ID,
  EOS_ID,
  EN_HFC_26K,
  listCartridges,
  getCartridge,
  verifyCartridge,
  TIERS,
  planVoice,
  estimateS2CostUsd,
  englishToIpa,
  wordToIpa,
  ipaForText,
  LEXICON_SIZE
};
