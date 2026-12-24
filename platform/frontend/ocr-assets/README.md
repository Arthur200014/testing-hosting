# Optional local printed-text OCR (SA-11)

This component supplies an **editable transcription aid**, not handwriting recognition, mathematical parsing, an AI grade, a model provider, or automated feedback. It runs only in an explicitly started teacher-side browser worker using an already authorized, hash-verified single sealed PNG/JPEG. It does not upload the image to a provider, save a transcription, mutate submissions/grades, or activate for students. An unsupported/low-memory browser or unavailable asset pack is a normal failure-closed case. The standard homework review still works.

## Reproducible sources and scope

- Official Tesseract.js **7.0.0**, `tesseract.js-core` **7.0.0** from the official npm registry. The exact tarballs' SHA-512 SRI and the selected files' SHA-256/length are pinned in `build.mjs`. Build-time extraction uses fixed members of verified archives; no package installation hooks. Both are Apache-2.0. Sources: <https://github.com/naptha/tesseract.js/tree/v7.0.0>, <https://github.com/naptha/tesseract.js-core>.
- Official Tesseract `tessdata_fast` **4.1.0**, Apache-2.0, <https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0>. The repository includes deterministic gzip of the verified official model bytes, not any pupil data. The build rechecks both compressed and decompressed sizes and SHA-256.

| Model | Official raw bytes | Official raw Git blob | Raw SHA-256 | Gzip bytes | Gzip SHA-256 |
|---|---:|---|---|---:|---|
| `eng` | 4,113,088 | `bbef4675053b5b468cdb477053e28b1c698ba08e` | `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2` | 1,967,599 | `f1c22599ed6fd3eb821d87fdb43e09f98b61179a4abe38c43cfca2cdcb9f5ec2` |
| `rus` | 3,861,738 | `b146cb2263acbc6383f8e92ea0ce759537687bb8` | `e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225` | 1,599,713 | `5693b2a0efe21b66d3d8e74c53fcfb1f836e0a0169373633facc617479164df5` |

`models/LICENSE` is the exact upstream license (Git blob `d645695673349e3947e8e5ae42332d0ac3164cd7`). The output also preserves npm engine and bundled dependency notices. No model or worker is fetched at browser runtime from npm, GitHub or CDN.

## Build and admission

Run `node platform/frontend/ocr-assets/build.mjs` in the checkout (requires Node24, npm and GNU tar). For offline reproducibility, the test-only `--archives <directory>` accepts precisely the two SHA-512 verified `.tgz` files. Build produces `platform/frontend/ocr-assets-dist` (13 files + pinned manifest; assets total 15,481,996 bytes). The three LSTM wrappers have embedded WASM; no extra raw `.wasm` variants or legacy models are shipped. Do not commit the generated pack. Normal Docker build copies the separate root-owned, read-only verified pack to `board-cabinet/ocr/`. If optional pack acquisition/verification fails, Docker logs `TAS_PRINTED_OCR_DISABLED`; no OCR capability marker or route is admitted, and the ordinary TAS starts. Actual CI must build the exact pack (not rely on that disabled fallback) and run the acceptance proof.

Asset admission independently validates the fixed manifest digest, all pins and exact directory inventory (including symlink rejection), then streams verified files from `/board-pilot/cabinet/ocr/7.0.0-fast4.1.0/`. It does not retain models in server memory or relax the existing cabinet asset limits. Only the two workers receive the restrictive resource CSP allowing same-origin scripts and WASM compilation (not general JavaScript dynamic eval). Public vendor/model bytes are immutable/cacheable; the app-owned runner is no-store. There is a dedicated eight-concurrent-stream server lane. Setting `ReactCabinet__PrintedOcrEnabled=false` disables both the marker and route on the next app start. Other teacher/student flags and permissions are unchanged.

At runtime the UI starts one local task with a 15-second end-to-end cap; the dedicated owner independently checks input bytes/MIME, dimensions (4 MP, max side 4096), single frame, no APNG, and supported JPEG structure; transfer is an ArrayBuffer with no URL or credentials. Public assets only are fetched on demand. A fresh worker is shut down after the task, including cancellation or stale drawer/account scope. Maximum result text is 20,000 characters, interpreted as text only. Paths and credentials never enter the vendor worker. Browser/device memory caps are conservative; a local worker is not a guarantee of safe handwriting or formula interpretation.

## Acceptance

`dotnet run --project platform/tests/PrintedOcrAssets.Proof/PrintedOcrAssets.Proof.csproj -- "$PWD/platform/frontend/ocr-assets-dist"` runs the actual .NET route/admission proof against the exact built pack, including absence, corruption, extra paths, symlink, worker CSP, raw gzip bytes, MIME, actual streamed digest, and license.

Independent feasibility before integration on six generated printed PNG/JPEG cases in Chromium 158 (local loopback, no network attempts to external origins) gave 211–493 ms recognition operation time with fresh model downloads; actual cold engine/model bytes 6,047,634 mono English / 7,647,347 bilingual (plus owner script). No assets were requested before explicit start. Cancellation during initialization and recognition removed both worker targets; stale superseding fetch did not overwrite a later result. Sampled **whole browser** process RSS was approximately 294.5 MiB baseline, 445.6 MiB max during dense 3.7 MP cancellation; this is neither worker-only memory nor a mobile measurement. This is a feasibility sample, not a population/device performance guarantee.

Printed plain Russian JPEG text was exact in one synthetic case; mixed Latin/Cyrillic text sometimes misread Latin `x` as Cyrillic `х`, and a printed `3x` as `Зх`. Printed mathematical glyphs had 38.46% character error and stacked fractions 66.67%. Generic OCR is not accepted for automatic math or handwritten work, even for apparently clear images. Any teacher-facing copy must keep this limitation and require manual review.
