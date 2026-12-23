// s0-voice — pure domain layer. Zero Node built-in imports, zero I/O, zero network.
// System 0 Voice: composable zero-GPU edge/browser TTS built on the 53 KB sanoTTS cartridge.

// --- sanoTTS tiny runtime (parse / synth / stream) -----------------------------------------------
export {
  TINY_MAGIC,
  TINY_VERSION,
  TINY_HEADER_BYTES,
  N_THETA,
  N_OUT,
  MAX_FRAMES,
  TinyFormatError,
  parse_blob as parseBlob,
  stored_numbers as storedNumbers,
  roundHalfEven as roundHalfEven,
  durations,
  controls,
  synthesize_ids as synthesizeIds,
  stream_ids as streamIds,
  sha256Hex,
  sha256HexSync,
  isTinyMeta as isTinyMeta,
  loadTinyVoice as loadTinyVoice,
  loadTinyVoiceFromUrl as loadTinyVoiceFromUrl
} from "./tiny_voice.js";

export { SR as SAMPLE_RATE, HOP as HOP } from "./nano_dsp.js";

// --- multi-voice cartridge registry + SHA-256 integrity ------------------------------------------
export {
  CARTRIDGE_SCHEMA,
  EN_HFC_26K,
  listCartridges,
  getCartridge,
  hasCartridge,
  registerCartridge,
  resetRegistry,
  cartridgeDigest,
  verifyCartridge
} from "./cartridge.js";

// --- phoneme ids (unpadded) ----------------------------------------------------------------------
export {
  PAD_ID,
  BOS_ID,
  EOS_ID,
  hasPadIds,
  idsFromIpa,
  idsFromPhonemeConfig,
  checkIds
} from "./phonemes.js";

// --- offline English G2P: lexicon + letter-to-sound tree distilled from CMUdict (no espeak, no WASM)
export { LEX, LEXICON, LEXICON_SIZE, LTS_MODEL, wordToIpa, englishToIpa, ipaForText } from "./g2p.js";

// --- written text -> speakable words: 911, $5.99, 10:30 pm, 5 mg, Dr. Smith, curly quotes -----------
export { speechTokens, splitSentences } from "./normalize.js";

// --- sentence-by-sentence speech with word timings, speed control, and a loudness finish -----------
export { prepareSpeech, wordTimings, speakStream, createFinish } from "./speak.js";

// --- English text -> unpadded phoneme ids (G2P + longest-match Piper id map) ---------------------
export { textToIds } from "./text.js";

// --- S0 / S1 / S2 routing contract ---------------------------------------------------------------
export {
  TIERS,
  S2_LIST_USD_PER_1K_CHARS,
  estimateS2CostUsd,
  planVoice,
  offlineTiers
} from "./routing.js";

// --- pre-synthesized ack bank: 5 reflex acks cached at boot, getAck() in < 0.1 ms ---------------
export {
  DEFAULT_ACKS,
  DEFAULT_ACK_KEYS,
  createAckBank
} from "./ack-bank.mjs";

// --- barge-in: Float32Array packet queue with click-free linear fade on interrupt ----------------
export {
  DEFAULT_FADE_SAMPLES,
  createAudioPacketQueue
} from "./barge-in.mjs";
