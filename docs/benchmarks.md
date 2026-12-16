# Benchmarks

Measured with [`dev/benchmark.js`](../dev/benchmark.js) on Node `v24.15.0` (Windows x64) against `cheerio`, `htmlparser2`, and `parse5`.

| Workload | `flex-parse` (`parse -> Virty`) | `flex-parse` (`parseEvents` SAX) | `flex-parse` (`tokenizeStream`) | `htmlparser2` | `cheerio` | `parse5` |
| - | - | - | - | - | - | - |
| **1. Gmail HTML** *(4.0 KB)* | `0.049 ms` *(80.8 MB/s)* | `0.028 ms` *(142.1 MB/s)* | `0.006 ms` *(697.2 MB/s)* | `0.038 ms` | `0.154 ms` | `0.085 ms` |
| **2. Large HTML Page** *(80.9 KB)* | `0.855 ms` *(92.5 MB/s)* | `0.430 ms` *(184.0 MB/s)* | `0.150 ms` *(526.4 MB/s)* | `0.965 ms` | `3.354 ms` | `1.777 ms` |
| **3. Real XLSX OOXML** *(10 files, 25.4 KB)* | `0.623 ms` *(39.9 MB/s)* | `0.211 ms` *(117.7 MB/s)* | `0.128 ms` *(194.1 MB/s)* | `0.355 ms` | `0.528 ms` | N/A |
| **4. Large OOXML Worksheet** *(492.4 KB)* | `13.250 ms` *(36.3 MB/s)* | `4.046 ms` *(118.8 MB/s)* | `2.154 ms` *(223.3 MB/s)* | `7.815 ms` | `12.325 ms` | N/A |
| **5. Hostile / Malformed HTML** *(20.0 KB)* | `0.632 ms` *(30.9 MB/s)* | `0.301 ms` *(64.9 MB/s)* | `0.100 ms` *(194.4 MB/s)* | `0.433 ms` | `1.669 ms` | `0.640 ms` |
| **6. Chunked Streaming** *(4 KB chunks, 492.4 KB)* | `13.834 ms` *(34.8 MB/s)* | `4.697 ms` *(102.4 MB/s)* | N/A | `8.610 ms` | N/A | N/A |

## Lexer vs. Tree Builder + Virty DOM Breakdown

| Workload | Total (ms) | Lexer (ms / MB/s) | Tree+Virty (ms) | Lexer % | Virty % |
| - | - | - | - | - | - |
| 1. Gmail HTML | `0.049` | `0.006 / 697 MB/s` | `0.043` | `11.6%` | `88.4%` |
| 2. Large HTML Page | `0.855` | `0.150 / 526 MB/s` | `0.705` | `17.6%` | `82.4%` |
| 3. Real XLSX (10 files) | `0.623` | `0.128 / 194 MB/s` | `0.495` | `20.5%` | `79.5%` |
| 4. Large OOXML (2.5k rows) | `13.250` | `2.154 / 223 MB/s` | `11.096` | `16.3%` | `83.7%` |
| 5. Hostile HTML | `0.632` | `0.100 / 194 MB/s` | `0.532` | `15.9%` | `84.1%` |

In DOM mode (`parse()`), the lexer takes `11.6%–20.5%` of total runtime while Virty node construction takes `79.5%–88.4%`. Skipping DOM construction with `parseEvents()` runs `1.76x–3.27x` faster than `parse()`.
