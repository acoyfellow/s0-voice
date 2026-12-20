# s0-voice · constrained Linux ARM64 C runtime

A dependency-free C implementation of the same 53 KB `en-hfc-26k` sanoTTS cartridge that
`src/domain/` runs in JS. For airgapped, low-RAM, or offline Linux ARM64 devices that have
no Node, no browser, and no network.

| file | what |
|---|---|
| `snt_tiny.c` | the sanoTTS tiny runtime: parse the cartridge blob, synthesize PCM |
| `snt_tiny.h` | public API (`snt_tiny_load`, `snt_tiny_synthesize`, `snt_tiny_arena_bytes`) |
| `snt_tiny_cli.c` | reads phoneme ids on stdin, writes 24 kHz S16_LE PCM on stdout |
| `build-aarch64.sh` | builds a static `aarch64` ELF (zig cc / aarch64-linux-gnu-gcc / native gcc) |
| `receipts/arm64-silent-e2e.json` | measured hardware receipt |

## Measured benchmark

Constrained Linux ARM64 (1.5 GHz quad-core, 30 KB RAM arena, 12.7x RT):

| metric | value |
|---|---|
| utterance | "Hello from System Zero" (1.92 s @ 24 kHz, 46,080 samples) |
| synthesis | **151 ms** (RTF 0.0786) |
| realtime factor | **12.7x** |
| arena | **30,240 B** |
| WAV sha256 | `4f385c7a7eb5d9dabc7236580a36bc5b1856390ca42d4a1784aee003d4ec5d99` |
| thermal | zone0 55.0 C -> 58.6 C, envelope 65 C, ok |

Full receipt: `receipts/arm64-silent-e2e.json`. Static ELF is 91,080 B (musl libc startup +
stdio); the model itself is the same 53,254 B `tiny_f16.bin`.

## Build and run

```sh
cd targets/arm64-linux
./build-aarch64.sh

# phoneme ids on stdin (BOS..EOS, no PAD 0) -> 24 kHz S16_LE mono PCM on stdout
./snt_tiny_aarch64 ../../src/cartridges/en-hfc-26k/tiny_f16.bin < ids.txt > out.pcm
```

Get the ids from the pure JS G2P on any machine that has Node:

```sh
node ../../bin/s0-voice.mjs --ids "Hello from System Zero" > ids.txt
```

On a host with Node, `bin/s0-voice.mjs` does the whole path (text -> ids -> 24 kHz WAV) with
zero dependencies; this C runtime is for hosts that have no Node at all.

## Where the ids come from

The C runtime consumes ids, not text. Upstream, ids are produced by `espeak -v en-us -q --ipa`
plus the cartridge's `piper-phoneme-config.json`, or offline by `bin/s0-voice.mjs --ids`.
