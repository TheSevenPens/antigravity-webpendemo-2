# Stage 3A Performance Log

Measured in **visible Chrome with GPU** (`Chrome/159.0.8154.59`, `NVIDIA GeForce RTX 3060`, Windows) at **`2.25×` display scale** on a **`4000 × 3000`** document.

## 12-Layer Document Benchmark (2 Groups, Mask, HSL Adjustment Above Active)

Structural below-layer tile cache check (`GM5`, `M42`) + real GPU frame timings:

| Scenario (`4000 × 3000`, `2.25×`) | Work p50 | Work p95 | Pen-up | Ops Run / Total | Dropped (>25 ms) |
| --- | ---: | ---: | ---: | :---: | ---: |
| **12-layer + HSL adj above @ Fit (16 px)** | 1.20 ms | 6.20 ms | 5.3 ms | **2 / 15** | 0 / 50 |
| **12-layer + HSL adj above @ 200% (16 px)** | 1.70 ms | 3.30 ms | 4.8 ms | **2 / 15** | 0 / 50 |
| **12-layer top (no adj) @ Fit (16 px)** | 1.50 ms | 1.90 ms | 2.7 ms | **1 / 14** | 0 / 50 |
| **12-layer + HSL adj above @ Fit (200 px)** | 5.60 ms | 7.10 ms | 12.3 ms | **2 / 15** | 0 / 50 |

## PF8 Big Brushes (`stage-3a/index.html`, `4000 × 3000` @ Fit, `2.25×` scale)

| Scenario (`200 px` max size) | Sec 1 | Sec 2 | Sec 3 | Sec 4 | p95 | Pen-up | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| Round 200 px figure-8 | 6.44 ms | 6.18 ms | 7.14 ms | 6.61 ms | 10.10 ms | 52.6 ms | **PASS** |
| Airbrush 200 px figure-8 | 6.23 ms | 6.16 ms | 5.70 ms | 6.40 ms | 9.60 ms | 63.1 ms | **PASS** |
| Airbrush 200 px held still (3 s) | 0.41 ms | 0.47 ms | 0.29 ms | — | 1.00 ms | 1.2 ms | **PASS** |
| Eraser 200 px figure-8 | 7.28 ms | 6.41 ms | 6.41 ms | 6.70 ms | 9.90 ms | 67.1 ms | **PASS** |
| Pencil 200 px upright (0°) | 8.28 ms | 7.97 ms | 7.89 ms | 7.96 ms | 12.10 ms | 92.1 ms | **PASS** |
| Pencil 200 px leaning (65°) | 14.60 ms | 15.19 ms | 15.06 ms | 15.25 ms | 21.80 ms | 124.0 ms | **PASS** |
| Round 200 px `taper=120`, `smooth=0.85` | 6.76 ms | 6.25 ms | 6.24 ms | 6.16 ms | 10.20 ms | 366.3 ms | **PASS** |
