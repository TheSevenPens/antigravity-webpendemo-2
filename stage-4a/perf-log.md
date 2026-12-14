# Stage 4A Performance Log

- **Hardware / Browser:** Windows headless Chromium (`Chrome/159.0.8154.59`)
- **Guide commit:** `984b0ccc6ebeec5055b6881137e1f2241a5a3b40`
- **Target (Spec 4A):** Switching between two `4000 × 3000` 10-layer documents must show the other document within **250 ms**, and the first stroke after switching must be as fast as any.

## Before vs After Optimization

| Scenario (two 4000 × 3000 10-layer docs, 3 painted layers each) | Scale | Switch 1→2 | Switch 2→1 | First stroke (25 pts) | Second stroke (25 pts) | Result |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Before (float32 full-doc sync + eager 48 MB stroke tile cache on switch) | 1× | 648.8 ms | 638.5 ms | 2.6 ms | 2.0 ms | FAIL (>250 ms) |
| After (`skipCache` on non-stroke full-doc sync + 4-px `Uint32Array` zero-skip + fast 8-bit normal path) | 1× | 191.3 ms | 205.8 ms | 4.0 ms | 4.2 ms | **PASS (<250 ms)** |
| After | 2× | 189.6 ms | 185.8 ms | 2.9 ms | 2.3 ms | **PASS (<250 ms)** |
| After | 3× | 183.6 ms | 185.5 ms | 2.2 ms | 2.0 ms | **PASS (<250 ms)** |

## Notes
- Background documents drop their cached below-layer composite tiles (`doc.invalidateCache()`) when deactivated and rebuild their display canvas on activation.
- First stroke after switching lazily populates only the touched `64 × 64` stroke tiles, keeping first-stroke latency identical to subsequent strokes (~2–4 ms).
