#!/usr/bin/env node
// s0-voice — System 0 Voice CLI. Offline, zero external dependencies, silent by default.
//
//   node bin/s0-voice.mjs "Build passed. Approval needed." --out build.wav
//   echo "Two alerts fired." | node bin/s0-voice.mjs > alerts.wav
//   node bin/s0-voice.mjs --ipa "hello world"
//   node bin/s0-voice.mjs --plan "Approval needed." --neural
//   node bin/s0-voice.mjs --verify
//
// It never opens an audio device: it writes a 24 kHz S16_LE mono WAV to --out (or stdout when
// piped) using the pure src/domain/ G2P (lexicon + letter-to-sound tree) and the 53 KB
// en-hfc-26k cartridge. Pipe it to whatever speaker tool you already have.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseBlob,
  speakStream,
  createFinish,
  prepareSpeech,
  verifyCartridge,
  planVoice,
  textToIds,
  checkIds,
  hasPadIds,
  listCartridges,
  wordToIpa,
  LEXICON_SIZE,
  SAMPLE_RATE,
  EN_HFC_26K
} from "../src/domain/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CART = path.join(ROOT, "src", "cartridges", EN_HFC_26K.id);
const MODEL_PATH = path.join(CART, EN_HFC_26K.model);
const CFG_PATH = path.join(CART, EN_HFC_26K.phonemeConfig);

const HELP = `s0-voice — System 0 Voice CLI (offline, zero dependencies, $0, silent by default)

USAGE
  s0-voice "<text>" [--out <file.wav>] [options]
  echo "<text>" | s0-voice [--out <file.wav>] [options]

OUTPUT
  --out <file>        write a 24 kHz S16_LE mono WAV to <file> ("-" = stdout)
  (default)           no --out: if stdout is piped, write the WAV to stdout;
                      if stdout is a terminal, print IPA + stats and write nothing
  --raw               write raw S16_LE PCM (no RIFF header) instead of WAV
  --json              print a synthesis stats JSON line to stderr

TEXT / ROUTING
  --ipa               print the offline G2P IPA for the text and exit
  --ids               print the phoneme ids (BOS..EOS, no PAD 0) and exit
  --plan              print the S0/S1/S2 routing plan (see --cached, --neural, --language)
  --cached            plan as S1 (a cached S0 clip already exists)
  --neural            plan as S2 (caller wants cloud neural quality)
  --language <tag>    BCP-47 language tag for --plan (default: en)
  --verify            verify the bundled cartridge (size + SHA-256 + parse) and exit
  --list              list registered cartridges and exit
  --words <word>      print the IPA for one word and exit
  --seed <n>          noise seed (default 7)
  --rate <x>          speaking speed, 0.25 to 4 (default 1)
  --warm              warmer tone
  --length-scale <x>  duration scale (default 1.0; same as --rate 1/x)
  --help              this text

EXAMPLES
  s0-voice "Build passed." --out build.wav
  s0-voice "Approval needed." | aplay -f S16_LE -r 24000 -c 1
  s0-voice "Two alerts fired." --json > alerts.wav
  s0-voice --plan "Approval needed." --neural
  s0-voice --verify

Nothing is played and nothing is fetched. The cartridge is read from this repo
(${EN_HFC_26K.model}, ${EN_HFC_26K.modelBytes} B, SHA-256 ${EN_HFC_26K.modelSha256}).
`;

function parseArgs(argv) {
  const opts = {
    text: [],
    out: null,
    raw: false,
    json: false,
    ipa: false,
    ids: false,
    plan: false,
    cached: false,
    neural: false,
    language: "en",
    verify: false,
    list: false,
    words: null,
    seed: 7,
    lengthScale: 1.0,
    warm: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${a}`);
      return argv[++i];
    };
    if (a === "--out" || a === "-o") opts.out = next();
    else if (a === "--raw") opts.raw = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--ipa") opts.ipa = true;
    else if (a === "--ids") opts.ids = true;
    else if (a === "--plan") opts.plan = true;
    else if (a === "--cached") opts.cached = true;
    else if (a === "--neural") opts.neural = true;
    else if (a === "--language") opts.language = next();
    else if (a === "--verify") opts.verify = true;
    else if (a === "--list") opts.list = true;
    else if (a === "--words") opts.words = next();
    else if (a === "--seed") opts.seed = Number(next());
    else if (a === "--rate") opts.lengthScale = 1 / Number(next());
    else if (a === "--warm") opts.warm = true;
    else if (a === "--length-scale") opts.lengthScale = Number(next());
    else if (a === "--help" || a === "-h") opts.help = true;
    else if (a.startsWith("--")) throw new Error(`unknown option: ${a} (try --help)`);
    else opts.text.push(a);
  }
  return opts;
}

function readStdin() {
  try {
    if (process.stdin.isTTY) return "";
    return fs.readFileSync(0, "utf8").trim();
  } catch {
    return "";
  }
}

function loadCartridge() {
  const bytes = new Uint8Array(fs.readFileSync(MODEL_PATH));
  const cfg = JSON.parse(fs.readFileSync(CFG_PATH, "utf8"));
  return { bytes, cfg };
}

/** 24 kHz S16_LE mono WAV bytes for Float32 PCM in [-1, 1]. */
function encodeWav(pcm, sampleRate = SAMPLE_RATE) {
  const dataBytes = pcm.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

function encodePcm16(pcm) {
  const buf = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i]));
    buf.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  return buf;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }

  if (opts.list) {
    const cartridges = listCartridges();
    for (const c of cartridges) {
      process.stdout.write(`${c.id}  ${c.modelBytes} B  ${c.modelSha256}  ${c.language}  ${c.sampleRate} Hz  g2p=${LEXICON_SIZE} words\n`);
    }
    return 0;
  }

  if (opts.words !== null) {
    process.stdout.write(`${opts.words}  ${wordToIpa(opts.words)}\n`);
    return 0;
  }

  if (opts.verify) {
    const bytes = new Uint8Array(fs.readFileSync(MODEL_PATH));
    const v = await verifyCartridge({ id: EN_HFC_26K.id, bytes });
    process.stdout.write(JSON.stringify(v, null, 2) + "\n");
    return v.ok ? 0 : 1;
  }

  const text = (opts.text.join(" ") || readStdin() || "").trim();

  if (opts.plan) {
    const plan = planVoice({
      text: text || "Hello from System Zero.",
      language: opts.language,
      cached: opts.cached,
      quality: opts.neural ? "neural" : "fast"
    });
    process.stdout.write(JSON.stringify(plan, null, 2) + "\n");
    return 0;
  }

  if (!text) {
    process.stderr.write("s0-voice: no text given (pass it as an argument, pipe it on stdin, or use --help)\n");
    return 2;
  }

  const { bytes, cfg } = loadCartridge();

  if (opts.ipa) {
    process.stdout.write(textToIds(text, cfg).ipa + "\n");
    return 0;
  }

  if (opts.ids) {
    const { ids, ipa } = textToIds(text, cfg);
    process.stderr.write(`ipa: ${ipa}\n`);
    process.stdout.write(ids.join(" ") + "\n");
    return 0;
  }

  const speech = prepareSpeech(text, cfg);
  if (!speech.sentences.length) {
    process.stderr.write("s0-voice: nothing to say (this voice only speaks English)\n");
    return 1;
  }
  if (speech.unspoken.length) process.stderr.write(`s0-voice: skipped (not English): ${speech.unspoken.join(" ")}\n`);
  const ids = speech.sentences.flatMap((s) => s.ids), ipa = speech.sentences.map((s) => s.ipa).join(" ");
  for (const s of speech.sentences) {
    const chk = checkIds(s.ids);
    if (chk.ok) continue;
    process.stderr.write(`s0-voice: invalid phoneme ids: ${chk.errors.join("; ")}\n`);
    return 1;
  }

  const weights = parseBlob(bytes);

  // First-chunk latency, measured exactly the way the gate measures it (4-frame first chunk).
  const t0 = performance.now();
  const finish = createFinish({ warmth: opts.warm ? 1 : 0 });
  const parts = [];
  let total = 0, firstChunkMs = 0;
  for (const { samples } of speakStream(weights, text, cfg, { seed: opts.seed, rate: 1 / opts.lengthScale })) {
    if (!parts.length) firstChunkMs = performance.now() - t0;
    parts.push(finish(samples));
    total += samples.length;
  }
  const pcm = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    pcm.set(p, off);
    off += p.length;
  }
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const durationSec = total / SAMPLE_RATE;

  const stats = {
    schema: "s0-voice.cli.v1",
    tier: "S0",
    voice: EN_HFC_26K.id,
    text,
    ipa,
    idCount: ids.length,
    padFree: !hasPadIds(ids),
    sampleRate: SAMPLE_RATE,
    samples: total,
    durationSec: +durationSec.toFixed(3),
    peak: +peak.toFixed(4),
    firstChunkMs: +firstChunkMs.toFixed(2),
    synthMs: +(performance.now() - t0).toFixed(2),
    costUsd: 0,
    gpuRequired: false,
    networkRequired: false
  };

  const outToStdout = opts.out === "-" || (opts.out === null && !process.stdout.isTTY);
  if (opts.out !== null && opts.out !== "-") {
    const payload = opts.raw ? encodePcm16(pcm) : encodeWav(pcm, SAMPLE_RATE);
    fs.writeFileSync(opts.out, payload);
    stats.out = opts.out;
    stats.bytes = payload.length;
  } else if (outToStdout) {
    const payload = opts.raw ? encodePcm16(pcm) : encodeWav(pcm, SAMPLE_RATE);
    process.stdout.write(payload);
    stats.out = "stdout";
    stats.bytes = payload.length;
  } else {
    stats.out = null; // terminal, nothing written — silent by default
  }

  if (opts.json || stats.out === null) {
    process.stderr.write(JSON.stringify(stats) + "\n");
  }
  if (stats.out === null) {
    process.stdout.write(`s0-voice: ${ids.length} ids · ${total} samples = ${durationSec.toFixed(2)} s @ ${SAMPLE_RATE} Hz · first chunk ${firstChunkMs.toFixed(1)} ms · $0 · no output written (use --out <file.wav>)\n`);
  }
  return 0;
}

main().then((code) => process.exit(code)).catch((err) => {
  process.stderr.write(`s0-voice: ${err && err.message ? err.message : err}\n`);
  process.exit(1);
});
