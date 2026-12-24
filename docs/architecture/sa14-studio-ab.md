# SA14 Studio catalogue optimization A/B

Before guarded manifest: `b75b75efc164520fd17f1d5cd246f8a9ad58f092612e5521f01f6cc09b9193bc`.
After guarded manifest: `c7aa7db3f3717cb21d95b6eba443a46054ad854df821dc8cf6d08e2fe9521bfb`.
The only product change is Studio catalogue local search and pagination (12 visible rows, source order retained, query/page survives opening a draft). The API payload, edit/save/publish/assignment/generation paths, theme, animation engine and storage are unchanged. Identical read-only local workload: 80 synthetic pupils, 65 classes/groups, 90 lessons, 300 homework rows, 100 Studio lessons; one browser/page at a time; width 320/390/1280, eight rounds x six routes, 144 navigations per version. Chromium 158, AMD EPYC runner visible 9 CPUs/10GiB, SwiftShader, normal motion. Shared runner load averages differed (before 0.95/0.63/0.65; after 1.66/0.92/0.74), so no production capacity or exact hardware-independent speed claim.
Time = actual navigation click → route-specific ready DOM + two animation frames. Nearest-rank p99 = observed max at n24 route samples. Long tasks counted whose start is inside sampled interval; frame gaps sampled via rAF. Cold authorized Home ready only single sample per width; not compared as a general speed claim.

| Route | Before p50/p95/p99 ms | After p50/p95/p99 ms | Before→after >50ms rAF gaps | Before→after DOM max |
|---|---:|---:|---:|---:|
| students | 54/78.2/93.8 | 46.1/79/93 | 0 → 0 | 372 → 372 |
| overview | 46.3/75.4/78.7 | 46/62.6/78.4 | 0 → 0 | 411 → 411 |
| lessons | 62.6/94.3/95.9 | 63.2/94.9/107.6 | 0 → 0 | 473 → 473 |
| homework | 62.7/95.8/112.6 | 62.6/94.6/106.8 | 0 → 0 | 327 → 327 |
| studio | 142.7/195.6/205.3 | 62.9/79.1/93.8 | 23 → 0 | 714 → 282 |
| home | 46.6/74.4/77.3 | 46.3/62.8/64.6 | 0 → 0 | 443 → 443 |

Studio p95 reduction: 59.6%; max rAF gap 150→16.8ms; 100 list rows→12. All 24 optimized Studio navigations had zero >50ms frame gap. The other routes had no >50ms frame gaps before or after and small shared-runner variability, not a basis for a system-wide speed improvement claim.

| Studio width | Before p95 ms | After p95 ms | Before max rAF gap ms | After max rAF gap ms |
|---|---:|---:|---:|---:|
| 320 | 205.3 | 93.8 | 150 | 16.8 |
| 390 | 154.5 | 78.6 | 83.4 | 16.8 |
| 1280 | 144.9 | 77.1 | 83.4 | 16.8 |

Both exact runs completed all 144 actions, zero horizontal overflow at all widths, zero JS errors, fixture errors, unexpected external origins or mutation requests. New actual canonical 100-row pagination/search browser test PASS (all 100 in source order across nine pages, case-insensitive across all rows; exact existing editor opens, search survives return, one original list read and one ordinary return refresh; 320/1280). Independent existing Studio workflow and SA12 generation canonical fixtures both PASS on optimized manifest. Typecheck and strict guarded build PASS.

Reproduction: platform/frontend/sa14-browser-profile.mjs, run after guarded build with TAS_PLAYWRIGHT and TAS_CHROMIUM and optional SA14_BROWSER_PROFILE_OUT; script only uses local strict fixture and read-only synthetic responses. Raw before and after JSON kept separately for all samples. This closes the isolated UI bottleneck, not the entire SA14 production load/DB/media acceptance.
