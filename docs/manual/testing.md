[← The manual](README.md)

# Testing

```bash
cmake --build build --config Release && ctest --test-dir build -C Release --output-on-failure
```

CI (`.github/workflows/ci.yml`, triggered on `pull_request` and `workflow_dispatch`) builds on Windows, Linux, and macOS and runs the full CTest suite on Linux under `xvfb-run -a` so `ffmpeg-bro-headless` exercises the Vulkan path. Every suite skips cleanly (rather than failing) when optional hardware, capture devices, camera files, or Parakeet weights are absent.

## Fixtures & Isolation

`ctest` runs two setup fixtures automatically (`FIXTURES_SETUP`):

- **`fixtures` (`ffmpeg-bro-mkfixture`)**: Generates deterministic test media into `build/fixtures/` (never checked into git):
  - `landscape.mp4`, `portrait.mp4`: moving bar + known tone, differing in size, aspect, frame rate, and length.
  - `silent.mp4`: video with no audio stream.
  - `sound.m4a`: audio with no video stream.
  - `rotated.mp4`: display matrix rotation metadata.
  - `telemetry.mp4`: real `gpmd` (GPMF) data stream with `SCAL` divisors.
  - `marks.m4a`: stationary noise bed with transients at 1 s, 3 s, 5 s and a 1000 Hz tone at 6.0-7.5 s.
  - `cues.srt`, `cues.ass`, `picture-cues.mkv`: text subtitle sidecars and a `dvdsub` bitmap subtitle track.
  - `av1.mp4`: AV1 video (written when an AV1 encoder is linked).
- **`clean-storage`**: Wipes `build/apphome/`. Each UI suite runs with `BRO_APP_HOME=build/apphome/<suite>` so `localStorage` and corpus state never leak between suites or pollute the application's own profile. When running a UI suite by hand, set `BRO_APP_HOME` to a scratch directory for repeatable results.

## Optional CMake Cache Inputs

Pass these at configure time to enable extra real-world sections in `telemetry` and `words`:

| CMake Variable | Used By | Purpose |
|---|---|---|
| `-DGOPRO_FILE=<path>` | `telemetry` | Verify the `gpmd` parser against a real GoPro `.MP4` |
| `-DPARAKEET_DIR=<dir>` | `words` | Parakeet checkpoint directory for real transcription assertions |
| `-DSPEECH_FILE=<path>` | `words` | Recording with speech for `words` |

## CTest Suites

Run a single suite by CTest name (fixtures run automatically):

```bash
ctest --test-dir build -C Release -R ui-export --output-on-failure
```

### Native C++ Suites

| CTest Name | Binary & Standalone Usage | Covers |
|---|---|---|
| `decode` | `ffmpeg-bro-decodetest <file> [--rotated <file>] [--sound-only <file>]` | In-process decoder registry, demux, reordering, seek, rotation, audio-only |
| `export` | `ffmpeg-bro-exporttest <file> [<file2>]` | Timeline compositor, geometry, opacity, audio mix, multi-stream dispositions/tags, cancel |
| `capabilities` | `ffmpeg-bro-captest <file>` | Dynamic enumeration of muxers, demuxers, protocols, devices, decoders, options, named-muxer render |
| `inputs` | `ffmpeg-bro-inputtest <file> [<rotated>] [<cues>]` | Forced demuxer, option rejection, `-ss`/`-t`, async probe deadlines, `/@fx/` filter views |
| `sequences` | `ffmpeg-bro-seqtest <fixture-dir>` | Image sequence grouping, stills, `-stream_loop`, concat lists, numbered image output |
| `playback` | `ffmpeg-bro-playbacktest <file>` | `OutputReader` frame cadence and clock invariants |
| `capture` | `ffmpeg-bro-capturetest out [<fixture-dir>]` | `lavfi` device open/record/stop, multi-input sessions, `movie` overlays, multi-file `also`, UDP loopback stream |
| `hardware` | `ffmpeg-bro-hwtest <file> [<av1.mp4>]` | Hardware device probing, multi-GPU indices, SW vs. HW decode PSNR (>= 40 dB), AV1 native decoder |
| `telemetry` | `ffmpeg-bro-datatest <telemetry.mp4> [<gopro.MP4>]` | GPMF parser, `SCAL` math, and fuzzing/truncation/nesting-bomb resilience |
| `marks` | `ffmpeg-bro-markstest <marks.m4a> [<silent.mp4>] [<sound.m4a>]` | `brosoundml::SensorHub` onset timestamps, tonal frequency, and audio-absent refusal |
| `words` | `ffmpeg-bro-wordstest <silent.mp4> <sound.m4a> [<parakeet-dir> <speech-file>]` | Parakeet framing contract, error ordering, and optional real transcription |
| `proxy` | `ffmpeg-bro-proxytest <file> [<portrait>]` | All-keyframe scrub proxy generation, aspect preservation, duration |

### Headless UI Suites

Run via `./build/Release/ffmpeg-bro-headless <app-dir> <script.js> [-- args]`:

| CTest Name | App Dir & Script | Covers |
|---|---|---|
| `ui-player` | `ui/ tests/ui_player.js -- <file> [<file2>] [<rotated>] [<sound>]` | Drop, play, scrub, step, zoom, crop, layout geometry, remote windowing, generators |
| `ui-sources` | `ui/ tests/ui_sources.js -- <file>` | Input editor, forced demuxer, demuxer/decoder option bags, windowing, non-blocking URL probe + Stop |
| `ui-hardware` | `ui/ tests/ui_hardware.js -- <file>` | Hardware decode/encode pickers and measured speed notice |
| `ui-export` | `ui/ tests/ui_export.js -- <file> <silent> <sound> <data>` | Stream rows for video-only, audio-only, and data-track inputs |
| `ui-sequence` | `ui/ tests/ui_sequence.js -- <fixture-dir>` | Sequence drop grouping, still hold, playback, numbered output preview |
| `ui-report` | `ui/ tests/ui_report.js -- <file>` | `av_log` drain, warnings, and filter metadata series |
| `ui-measure` | `ui/ tests/ui_measure.js -- <file>` | Measurement filters (`cropdetect`, `psnr`/`ssim`), plots, apply/refusal, A/B compare |
| `ui-subtitles` | `ui/ tests/ui_subtitles.js -- <fixture-dir>` | Carry, convert, burn-in, softcues, and bitmap `dvdsub` sub2video overlay |
| `ui-document` | `ui/ tests/ui_document.js -- <file> <file2>` | `.fbro` save/load round-trip, input/clip identity, cues, split undo stacks |
| `ui-output` | `ui/ tests/ui_output.js -- <file>` | Render monitor (`O`), whole-canvas filters, generators, live level meter |
| `ui-find` | `ui/ tests/ui_find.js -- <file>` | Corpus manifest loading, phrase matching, timeline placement |
| `ui-load` | `ui/ tests/ui_load.js -- <file>` | Many-clip decoder residency, non-quadratic graph derivation, node folding |
| `ui-filtergraph` | `ui/ tests/ui_filtergraph.js` | Pure `buildSpec()` to `-filter_complex` translation (no media needed) |
| `ui-graph` | `ui/ tests/ui_graph.js [-- <file>]` | Graph model, chain printer, storage round-trip, socket wiring gestures |
| `ui-capture` | `ui/ tests/ui_capture.js` | Capture stage over `lavfi`, region drag, `also` multi-file, UDP output (no media needed) |
| `ui-open-start` | `ui/ tests/ui_open_start.js` | Opening a `.fbro` document at launch via `FFMPEG_BRO_OPEN` |
| `ui-open-player` | `ui/ tests/ui_open_player.js` | Opening a single media file at launch in player mode via `FFMPEG_BRO_OPEN` |
| `supercut` | `supercut/ tests/supercut.js -- <file>` | Supercut app: search, mix, all four mouse card gestures, `.fbro` round-trip, export |

### UI Actuation Suites

Nine CTest suites in `tests/actuate/` drive real pointer and keyboard events across every stage:
`actuate-nav`, `actuate-compose-transport`, `actuate-compose-timeline`, `actuate-compose-viewer`, `actuate-sources`, `actuate-capture`, `actuate-graph`, `actuate-export`, `actuate-shortcuts`.

## Use-Case Journeys (Manual)

Twelve end-to-end scripted workflows live in `tests/usecases/` (`uc01_trim_and_post.js` through `uc12_logo_in_the_corner.js`). They are not registered with CTest and run standalone:

```bash
./build/Release/ffmpeg-bro-headless ui/ tests/usecases/uc03_lossless_cut.js
./build/Release/ffmpeg-bro-headless ui/ tests/usecases/run_all.js
```

## Performance Benchmarks

Two standalone tools measure seek/decode and UI performance:
- `ffmpeg-bro-perftest` (`tests/perf_test.cpp`): breaks down seek latency into demuxer seek, decode, and YUV-to-RGB conversion.
- `tests/perf_ui.js`: UI frame timing benchmark via `ffmpeg-bro-headless`.
