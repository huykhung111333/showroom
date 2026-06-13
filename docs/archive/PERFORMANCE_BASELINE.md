# Showroom Performance Baseline

Last measured: 2026-06-13

## Measurement Profiles

Build before measuring:

```powershell
cd frontend
npm run build
```

Headless regression profile:

```powershell
$env:PERF_DEBUG="1"
npm run test:perf
```

Hardware-GPU profile:

```powershell
$env:PERF_DEBUG="1"
$env:PERF_HEADED="1"
$env:PERF_REQUIRE_HARDWARE_GPU="1"
npm run test:perf
```

Set `PERF_DPR=2` to measure a high-DPR drawing buffer. The test attaches a
`performance-baseline.json` report and fails with the detected renderer when a
hardware-GPU profile falls back to software rendering.

## Local Baseline

Machine: NVIDIA GeForce RTX 3060, Chromium WebGL 2, viewport 1280x720.

| Metric | Headless SwiftShader | Headed RTX 3060 DPR 1 | Headed RTX 3060 DPR 2 |
| --- | ---: | ---: | ---: |
| Canvas usable | 41,641-44,157 ms | 4,490 ms | 4,274 ms |
| Product config resource | 44-78 ms | 52 ms | 45 ms |
| GLB resource | 153-200 ms | 160 ms | 124 ms |
| HDR resource | 338-339 ms | 346 ms | 295 ms |
| Product View FPS | 1 | 60 | 60 |
| WASD FPS | 1 | 60 | 60 |
| p95 frame time | 1,266.7 ms | 16.8 ms | 16.8 ms |

The headless renderer was `ANGLE ... SwiftShader Device`; its 1 FPS result is a
software-rendering regression reference, not production FPS. Headed Chromium
used the RTX 3060 through ANGLE Direct3D11.

Initial showroom assets:

- `models/product.glb`: 34,741,352 bytes; about 999,786 triangles, 26 meshes,
  26 geometries, and 20 materials.
- `hdr/dawn.hdr`: 97,183,100 bytes; 8000x4000 and about 256 MB decoded.
- Initial GLB + HDR transfer: 131,924,452 bytes across two asset requests.
- Production minified JS: 1,326,506 bytes across ten chunks; largest chunk
  `vendor-three` is 723,434 bytes.

## Budget Policy

Stable CI gates enforced by the performance test:

- largest production JS chunk: at most 800,000 bytes
- total production JS: at most 1,500,000 bytes
- primary GLB: at most 40,000,000 bytes
- primary HDR: at most 110,000,000 bytes
- initial GLB/HDR requests: at most two, with measurable response sizes

Report without failing generic CI:

- resource and canvas-usable timing, because local/CI CPU and filesystem vary
- headless FPS, because SwiftShader throughput varies by runner
- hardware FPS, unless the run explicitly requires a suitable hardware GPU

Proposed production target, to validate on the actual supported device class:

- canvas usable p75: at most 5 seconds on broadband/warm CDN
- Product View and WASD: at least 50 FPS average and p95 frame time below 25 ms
- no asset should exceed the current CI size budgets; tighter budgets should be
  adopted after optimized assets pass visual review

## Bottleneck Evidence

1. GPU/rendering environment dominates the observed 1 FPS result: identical
   content runs at 60 FPS on hardware Chromium and 1 FPS on SwiftShader.
2. The 8000x4000 HDR is the largest transfer and decode/upload allocation.
3. The chair is about one million triangles; every product mesh casts and
   receives shadows, adding a shadow render pass with a 2048x2048 shadow map.
4. Production JS is secondary to the 132 MB initial asset transfer, though the
   Three.js chunk remains the largest JS chunk.
5. Three.js currently warns that `PCFSoftShadowMap` falls back to
   `PCFShadowMap`; `THREE.Clock` is also deprecated. These warnings should be
   cleaned up, but this baseline does not show either warning causing the
   hardware-GPU frame-rate problem.

Do not reduce visual quality solely from the SwiftShader result. Next
experiments should compare visually reviewed compressed/downsized GLB and HDR
variants on the intended lowest-spec production device.
