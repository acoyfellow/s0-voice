#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <time.h>
#include "snt_tiny.h"

static int pcm_to_stdout(const float *pcm, int n, void *user) {
    (void)user;
    int16_t buf[256];
    int i = 0;
    while (i < n) {
        int chunk = (n - i < 256) ? (n - i) : 256;
        for (int j = 0; j < chunk; j++) {
            float v = pcm[i + j];
            if (v > 1.0f) v = 1.0f;
            if (v < -1.0f) v = -1.0f;
            buf[j] = (int16_t)(v * 32767.0f);
        }
        if (fwrite(buf, sizeof(int16_t), (size_t)chunk, stdout) != (size_t)chunk) return 1;
        i += chunk;
    }
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) { fprintf(stderr, "Usage: snt_tiny <tiny_f16.bin> < ids.txt | aplay -f S16_LE -r 24000 -c 1\n"); return 1; }
    FILE *f = fopen(argv[1], "rb");
    if (!f) { perror("fopen"); return 1; }
    fseek(f, 0, SEEK_END); long sz = ftell(f); fseek(f, 0, SEEK_SET);
    void *blob = malloc((size_t)sz);
    if (!blob || fread(blob, 1, (size_t)sz, f) != (size_t)sz) { fprintf(stderr, "read failed\n"); return 1; }
    fclose(f);

    snt_tiny_model m;
    int rc = snt_tiny_load(&m, blob, (size_t)sz);
    if (rc != 0) { fprintf(stderr, "snt_tiny_load failed: %d\n", rc); return 1; }

    int32_t ids[512]; int n_ids = 0;
    while (n_ids < 512 && scanf("%d", &ids[n_ids]) == 1) n_ids++;
    if (n_ids == 0) { fprintf(stderr, "no phoneme ids on stdin\n"); return 1; }

    snt_tiny_params p; snt_tiny_default_params(&p);
    size_t arena_sz = 0;
    snt_tiny_arena_bytes(&m, n_ids, 256, &arena_sz);
    void *arena = malloc(arena_sz + 16);
    snt_tiny_stats st;

    struct timespec t0, t1;
    clock_gettime(CLOCK_MONOTONIC, &t0);
    rc = snt_tiny_synthesize(&m, &p, arena, arena_sz, ids, n_ids, pcm_to_stdout, NULL, &st);
    clock_gettime(CLOCK_MONOTONIC, &t1);
    double ms = (t1.tv_sec - t0.tv_sec) * 1000.0 + (t1.tv_nsec - t0.tv_nsec) / 1e6;
    double dur = st.samples / 24000.0;
    fprintf(stderr, "snt_tiny: rc=%d samples=%d (%.2fs) arena=%zuB synth=%.1fms RTF=%.4f (%.0fx realtime)\n",
            rc, st.samples, dur, st.arena_peak, ms, (ms / 1000.0) / dur, dur / (ms / 1000.0));
    free(arena); free(blob);
    return rc;
}
