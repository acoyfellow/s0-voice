#!/usr/bin/env bash
# s0-voice proof gate. Exit 0 only if every check passes.
#   1. src/domain/ purity — zero node: imports, no host-only API
#   2. shipped surface — zero npm / npx references (GitHub + Spore are the only distribution)
#   3. cartridge integrity (53,254 B + SHA-256), offline G2P, unpadded ids, real synthesis, <50 ms first chunk
#   4. full node --test suite (domain, G2P, routing, CLI, ARM64 targets, Worker /mcp + /status.json + /llms.txt, browser bundle)
set -euo pipefail
cd "$(dirname "$0")/.."

echo "=== s0-voice proof gate ==="
echo "node $(node -v)"

echo
echo "--- 1/4 domain purity: zero node: imports in src/domain/"
if grep -rn "node:" src/domain/; then
  echo "FAIL: host node: import found in src/domain/"
  exit 1
fi
if grep -rnE "require\(|process\.|__dirname|import\(['\"]fs" src/domain/; then
  echo "FAIL: host-only API found in src/domain/"
  exit 1
fi
echo "PASS  src/domain/ has zero node: imports (no fs/process/require)"

echo
echo "--- 2/4 zero registry installs: no npm / npx in the shipped surface"
NPM_HITS=$(grep -rnE '(^|[^a-zA-Z])npm([^a-zA-Z]|$)|(^|[^a-zA-Z])npx([^a-zA-Z]|$)' \
  README.md index.html src/page src/domain src/index.js src/status.js bin targets 2>/dev/null || true)
if [ -n "$NPM_HITS" ]; then
  echo "$NPM_HITS"
  echo "FAIL: npm/npx reference found in the shipped surface (GitHub + Spore only)"
  exit 1
fi
BARE_HITS=$(grep -rnE "from [\"']s0-voice[\"']" README.md index.html src/page src/domain src/index.js src/status.js bin targets 2>/dev/null || true)
if [ -n "$BARE_HITS" ]; then
  echo "$BARE_HITS"
  echo "FAIL: bare package import found (use canonical Spore or GitHub URL, never a registry namespace)"
  exit 1
fi
echo "PASS  zero npm/npx references and zero bare package imports in shipped surface"

echo
echo "--- 3/4 cartridge integrity + offline G2P + unpadded synthesis + first-chunk latency"
MEAS_LOG="$(mktemp)"
trap 'rm -f "$MEAS_LOG"' EXIT
node scripts/proof.mjs | tee "$MEAS_LOG"
node scripts/eval.mjs
MEAS_PASS=$(grep -c "^PASS " "$MEAS_LOG" || true)
MEAS_FAIL=$(grep -c "^FAIL " "$MEAS_LOG" || true)
if [ "$MEAS_FAIL" != "0" ]; then
  echo "FAIL: $MEAS_FAIL measurement check(s) failed"
  exit 1
fi

echo
echo "--- 4/4 node --test --test-reporter=tap test/*.test.mjs"
TEST_LOG="$(mktemp)"
trap 'rm -f "$MEAS_LOG" "$TEST_LOG"' EXIT
node --test --test-reporter=tap test/*.test.mjs > "$TEST_LOG" 2>&1 || { cat "$TEST_LOG"; echo "FAIL: node --test failed"; exit 1; }
tail -n 9 "$TEST_LOG"
TEST_PASS=$(grep -E "^# pass " "$TEST_LOG" | awk '{print $3}')
TEST_FAIL=$(grep -E "^# fail " "$TEST_LOG" | awk '{print $3}')
if [ "$TEST_FAIL" != "0" ] || [ "$TEST_PASS" = "0" ]; then
  cat "$TEST_LOG"
  echo "FAIL: $TEST_FAIL test(s) failed"
  exit 1
fi

# the two voice-systems patterns must be exercised by the test runner (zero extra cost, same run)
for T in "ack-bank: createAckBank pre-caches all 5 acks" "barge-in: interrupt(360) drops all queued packets"; do
  if ! grep -qF -- "${T}" "$TEST_LOG"; then
    echo "FAIL: missing voice-systems test: ${T}"
    exit 1
  fi
done
echo "PASS  ack-bank cache hit (0 synth calls) + barge-in interrupt(360) proven in node --test"

TOTAL=$((MEAS_PASS + TEST_PASS + 3))
echo
echo "=== gate summary ==="
echo "domain purity ............ PASS (1 check)"
echo "zero npm / npx ........... PASS (1 check)"
echo "measurement checks ....... PASS ($MEAS_PASS/$MEAS_PASS)"
echo "node --test .............. PASS ($TEST_PASS/$TEST_PASS)"
echo "voice-systems ............ PASS (ack-bank + barge-in)"
echo "total .................... $TOTAL/$TOTAL checks passed"
node -e 'const r=JSON.parse(require("fs").readFileSync("proof/last-gate.json","utf8")); console.log(`offline g2p .............. ${r.g2p.lexiconWords} words · "${r.g2p.sentence}"`); console.log(`first-chunk latency ...... ${r.firstChunk.msMedianWarm} ms (median of 7, warm, 4-frame first chunk = ${r.firstChunk.samples} samples)`); console.log(`synthesis ................ ${r.synthesis.samples} samples = ${r.synthesis.durationSec} s @ ${r.synthesis.sampleRate} Hz, peak ${r.synthesis.peak}, padFree=${r.synthesis.padFree}`); console.log(`cartridge ................ ${r.cartridge.modelBytes} B sha256 ${r.cartridge.modelSha256}`); console.log(`cost ..................... $${r.costUsd} · gpu=${r.gpu}`);'
echo "PASS: all $TOTAL checks passed"
exit 0
