// speak.js — text -> audio, one sentence at a time, with word timings. Pure ES module, zero host APIs.
//
// for (const s of speakStream(weights, "Call 911. Stay calm.", phonemeConfig)) {
//   play(s.samples);            // Float32Array, 24 kHz mono; first piece is 4 frames
//   if (s.words) highlight(s.words); // [{ start, end, from, to }]: characters in your text, seconds in the audio
// }

import { durations, stream_ids } from "./tiny_voice.js";
import { HOP, SR } from "./nano_dsp.js";
import { idsFromIpa } from "./phonemes.js";
import { sayToIpa } from "./g2p.js";
import { speechTokens, splitSentences } from "./normalize.js";

/** One sentence of tokens -> { ids, ipa, spans }: spans map id positions back to characters in the source text. */
export function sentenceToIds(tokens, idMap) {
  const space = idsFromIpa(" ", idMap, { bos: false, eos: false });
  const ids = [1], spans = [], ipa = [];
  for (const t of tokens) {
    const phon = t.say ? sayToIpa(t.say) : t.punct || "";
    if (!phon) continue;
    if (ipa.length) ids.push(...space);
    const a = ids.length;
    ids.push(...idsFromIpa(phon, idMap, { bos: false, eos: false }));
    ipa.push(phon);
    if (t.say) spans.push({ start: t.start, end: t.end, a, b: ids.length });
  }
  ids.push(2);
  return { ids, spans, ipa: ipa.join(" ") };
}

/** Text -> prepared sentences. `unspoken` lists words this English voice has no letters for. */
export function prepareSpeech(text, config) {
  const idMap = config && config.phoneme_id_map ? config.phoneme_id_map : config;
  if (!idMap || typeof idMap !== "object") throw new TypeError("s0-voice: speech needs a phoneme config ({ phoneme_id_map })");
  const tokens = speechTokens(text);
  return {
    sentences: splitSentences(tokens).map((s) => sentenceToIds(s, idMap)),
    unspoken: tokens.filter((t) => t.unspoken).map((t) => t.unspoken)
  };
}

/** When each word is said, in seconds from the start of its sentence. Exact: read off the model's own durations. */
export function wordTimings(weights, sentence, { lengthScale = 1 } = {}) {
  const { dur } = durations(weights, sentence.ids, lengthScale);
  const at = new Float64Array(dur.length + 1);
  for (let i = 0; i < dur.length; i++) at[i + 1] = at[i] + dur[i] * HOP / SR;
  return sentence.spans.map((w) => ({ start: w.start, end: w.end, from: at[w.a], to: at[w.b] }));
}

/**
 * Stream speech for any length of text. Yields { samples, sentence, sentences, words? }.
 *   rate   1 = normal, 0.5 = half speed, 2 = double speed (pitch does not change)
 *   gapMs  silence between sentences
 * `words` is present on the first piece of each sentence.
 */
export function* speakStream(weights, text, config, { rate = 1, seed = 7, gapMs = 140, firstChunkFrames = 4, chunkFrames = 128 } = {}) {
  if (!(rate >= 0.25 && rate <= 4)) throw new RangeError(`s0-voice: rate must be between 0.25 and 4, got ${rate}`);
  const lengthScale = 1 / rate, { sentences } = prepareSpeech(text, config);
  for (let s = 0; s < sentences.length; s++) {
    if (s && gapMs > 0) yield { samples: new Float32Array(Math.round(gapMs * SR / 1000 / rate)), sentence: s - 1, sentences: sentences.length };
    let words = wordTimings(weights, sentences[s], { lengthScale });
    for (const samples of stream_ids(weights, sentences[s].ids, { lengthScale, seed, firstChunkFrames, chunkFrames })) {
      yield words ? { samples, sentence: s, sentences: sentences.length, words } : { samples, sentence: s, sentences: sentences.length };
      words = null;
    }
  }
}

/**
 * Playback finish: lift quiet speech to a comfortable phone-speaker level without clipping, optionally warmer.
 * Streaming (keeps filter state between chunks). The raw synthesis is never modified; this returns new arrays.
 *   gain    linear gain before the soft limiter
 *   warmth  0..1: up to +4 dB below 250 Hz and -4 dB above 3.5 kHz
 */
export function createFinish({ gain = 2.6, warmth = 0 } = {}) {
  const pole = (hz) => 1 - Math.exp(-2 * Math.PI * hz / SR);
  const kLow = pole(250), kHigh = pole(3500);
  const lowGain = 10 ** (4 * warmth / 20) - 1, highGain = 10 ** (-4 * warmth / 20) - 1;
  let low = 0, mid = 0;
  const KNEE = 0.7;
  return (chunk) => {
    const out = new Float32Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) {
      const x = chunk[i];
      low += kLow * (x - low); mid += kHigh * (x - mid);
      const y = gain * (x + lowGain * low + highGain * (x - mid)), a = Math.abs(y);
      out[i] = a <= KNEE ? y : Math.sign(y) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE)));
    }
    return out;
  };
}
