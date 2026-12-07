# ffmpeg-bro Architecture & Technical Overview

`ffmpeg-bro` is a standalone desktop media application linking `libav*` directly into a [bro](https://github.com/wlejon/bro)-powered HTML/CSS/JavaScript UI. It exposes FFmpeg's capabilities through in-process native bindings (`src/native/`) rather than spawning CLI subprocesses.

## Binaries

Building the project produces three executables:

- **`ffmpeg-bro`** — The six-stage workbench (Compose, Sources, Capture, Graph, Encode, Write) backed by `ui/`.
- **`supercut`** — A single-purpose window backed by `supercut/` for searching transcribed recordings and cutting speech mixes.
- **`ffmpeg-bro-headless`** — The same engine driven by JavaScript scripts, used by the automated test suites and batch tools (such as [`tools/supercut.js`](../tools/README.md)).

## Source Layout

- **`src/native/`** — In-process `libavformat`, `libavcodec`, `libavfilter`, `libswscale`, and `libswresample` backend, hardware probing (`ffmpeg_hardware.cpp`), timeline/filtergraph export pipelines (`export_*.cpp`, `ffmpeg_export*.cpp`), capture sessions (`capture_graph.cpp`, `ffmpeg_capture*.cpp`), GPMF telemetry/data-track parsing (`data_gpmf.cpp`, `ffmpeg_data.cpp`), speech transcription & acoustic mark extraction (`transcribe.cpp`, `spoken_words.cpp`, `sound_marks.cpp`, `sound_meter.cpp`), and the `bro.ffmpeg` Bronze JS bindings (`bindings_*.cpp` via `bronze::embed` `Table`).
- **`ui/`** — Main six-stage workbench UI (`Capture → Sources → Compose → Graph → Encode → Write`, plus Find on `/`): timeline with Data and Marks lanes, viewer, node graph (`ui/graph/`), capture, encoding & export (`ui/export/`), command bar (`command.js`), measurement plots, and `.fbro` document serialization (`document.js`).
- **`corpus/`** — UI-free corpus storage, download/stream-copy, SRT/word indexing, and transcription orchestration shared by `supercut/` and `tools/`.
- **`supercut/`** — Single-window speech supercut UI sharing the underlying clips, edits, corpus, render engine, and `.fbro` document format.
- **`tools/`** — Headless CLI scripts driving `ffmpeg-bro-headless` (including batch corpus pulling and transcription).

## Architectural Seams

- **The render spec (`export_timeline.h` / `ui/export/`)** — One JSON spec describes every export, render-monitor (`O`) preview, still frame, and measurement pass. Both the track-stack compositor (`export_compositor.cpp`) and the `libavfilter` graph runner (`export_graph.cpp`) consume the same spec so preview, export, and the printed `ffmpeg` command stay in agreement.
- **The document & workspace (`ui/document.js`, `store.adopt()`)** — `.fbro` documents serialize the edit and workspace view; `localStorage` persists export settings and graph overlays per app profile (`BRO_APP_HOME`). Both pass through `store.adopt()` for version-tolerant sanitization.
- **Data tracks, acoustic marks, and spoken words** — Non-AV data streams (`gpmd` / GPMF telemetry) are parsed in `data_gpmf.cpp` and carried through on stream copy; audio onsets/transients and loudness metering share `sound_marks.cpp` and `sound_meter.cpp`; Parakeet transcription and word-level timing (`spoken_words.h` / `transcribe.cpp`) power both `supercut` and the workbench Find (`/`) panel via `bro.sense` (in the main app realm only; worker realms do not mount `bro.sense` or `bro.ffmpeg`).
- **Bronze JS host surface (`src/native/bindings_*.cpp`)** — Exposes `bro.ffmpeg` onto the Bronze engine realm using `bronze::embed` `Table` bindings, with Vulkan/Skia rendering and hardware-accelerated video/audio playback in-process.

## Core Pipeline & Capabilities

### Playback & Output Monitor
- **In-process decoding** — `libavcodec` decodes directly in-process, threaded across CPU cores with no proxy transcode, no intermediate files, and no subprocesses. What appears on screen is the decoder's output.
- **Render monitor (`O`)** — Pressing `O` puts the actual render pipeline on the program monitor instead of individual clips. It uses the same frame source the export walks, constructed live as you watch, so full-canvas burn-ins and generators with no clip behind them are rendered accurately rather than simulated.
- **Hardware accounting** — Hardware acceleration is probed and measured honestly on the current machine (typically accelerating encoding, rarely decoding). See [The card](manual/card.md).

### Dynamic Capability Enumeration
- Every demuxer (350+), muxer (180+), filter (500+), codec, and protocol linked into the build is enumerated directly from `libav*` at runtime rather than hardcoded, ensuring nothing linked into FFmpeg is artificially hidden.

### Timeline, Node Graph & Multi-Stream Export
- **Timeline** — Filmstrips and audio waveforms, multiple video tracks, trim, split, snap, drag-to-restack, and a grid layout for synchronized multi-clip walls. See [The timeline](manual/timeline.md) and [The picture](manual/picture.md).
- **Filtergraph** — The Graph stage renders the edit as the actual `-filter_complex` graph that executes it. Any `libavfilter` node can be added and wired manually, with live per-node previews rendered through the real export engine. See [The graph](manual/graph.md).
- **Multi-stream output** — Naming output pads on the graph lets you map multiple output streams from a single render (for example, cropping a dual-monitor recording into two streams in one file).
- **Per-stream export & destinations** — Supports stream copy without re-encoding (displaying keyframe cut costs), subtitle carry/convert/burn-in/extract, two-pass encoding, attachments, chapters, dispositions, fourccs, numbered image sequences, HLS/DASH, streaming URLs (`rtmp://`, `srt://`, …), and simultaneous multi-destination outputs via `tee`. See [Output](manual/output.md).
- **Command bar** — Every stage displays the real `ffmpeg` CLI invocation corresponding to the current edit, ready to copy into a shell.

### Capture, Measurement & Transcript Search
- **Capture** — Live preview and recording of screens, cameras, and microphones (with region selection dragged directly on the preview) using the same encoders as timeline exports. See [Capture](manual/capture.md).
- **Measurement** — Runs `cropdetect`, `blackdetect`, `ebur128`, PSNR/SSIM/VMAF, and related analysis filters over the render, plots results with one-click follow-up actions, and offers an A/B preview quantifying encode settings. See [Rendering](manual/rendering.md).
- **Corpus search (`/`)** — Searches transcribed recordings word-by-word from inside the timeline and moves the playhead directly to hits. See [Finding the material](manual/find.md).

## Supercut Workflow & Speech Models

`supercut` opens one window without stages, a node graph, or an encode form: a finder list on the left, the picture on the right, and a single row of cards along the bottom with four non-modal grab handles (reorder, trim, slip, speed).

- **Material acquisition** — Look up a broadcaster's past broadcasts and download selected ones with resume support, or point at an existing local folder of footage (indexed in place without copying).
- **GPU transcription** — Nightly builds compile `brotensor`'s GPU backend in (CUDA on Windows/Linux, Metal on macOS). On an RTX 4090, **Transcribe** runs at roughly 81× realtime (a six-hour recording finishes in about five minutes), and words become searchable as they arrive. CPU execution works without a GPU but is much slower.
- **Speech model weights** — Model weights are not bundled in the release zip. Without weights installed, **Transcribe** is hidden; **Get model** beside the channel box downloads the 2.5 GB Parakeet checkpoint (resumable and stoppable) into `models/parakeet` beside the binaries, or **Model…** points to an existing checkpoint. Lookup checks three locations: `models/parakeet` beside the binary, `brosoundml/weights/parakeet` in a `brosoundml` checkout, or in `bro`'s checkout.
- **Self-contained cuts** — Adding a moment (`+`) stream-copies it with ten seconds of handle on either side so the mix becomes its own compact footage (e.g., thirteen moments from four six-hour recordings take ~270 MB rather than 60 GB). Downloads, transcriptions, and cuts run concurrently in the background, tracked by the top bar counter.
- **The Line tab** — Type a sentence to find the cleanest take of each word in the speaker's voice, audition and tune takes, cut points, pace, and rests by ear, and insert the result into the mix with cuts snapped to each word's measured acoustic attack.
- **Shared document & corpus** — Shares `.fbro` documents, clips, edits, and rendering with `ffmpeg-bro`. The corpus lives in `build/corpus/` beside the executable and can also be managed from the CLI via [`tools/supercut.js`](../tools/README.md). Full reference: [manual/supercut.md](manual/supercut.md).

## Dependencies & Build Details

- **bro & ML libraries** — `bro` is declared via `bro_dependency()` in `CMakeLists.txt` (`cmake/bro_deps.cmake`), automatically using a sibling `../bro` checkout when present or fetching at configure time (override with `-DFETCHCONTENT_SOURCE_DIR_BRO=<path>`). `bro` includes `brotensor`, `brolm`, and `brosoundml` unconditionally (adding no extra vcpkg ports) to provide speech transcription and beat-cut transient detection that `libav*` does not offer.
- **vcpkg manifest** — There is no manual `vcpkg install` step. [`vcpkg.json`](../vcpkg.json) declares all third-party libraries pinned via `builtin-baseline` to the same `microsoft/vcpkg` commit as `bro`, installed automatically into `build/vcpkg_installed` during configure. The first configure builds FFmpeg and its dependencies from source; subsequent builds reuse the cache.
- **Prebuilt `bro` fast path (Linux/macOS)** — With a built sibling `../bro/build` and system FFmpeg packages via `pkg-config`, passing `-Dbro_DIR=../bro/build` links shared `libbro` directly instead of recompiling `bro` as a subproject.

## Known Limitations (Summary)

The complete inventory lives in [manual/not-yet.md](manual/not-yet.md). Key caveats to know upfront:

- **Clips view vs. Render view (`O`)** — With clips on the monitor, playback shows each clip's own filters, not whole-canvas filters, soft subtitle tracks, or standalone generators. Clips whose filters cannot be previewed honestly (such as a downstream resize or fork) display an `fx` badge instead of rendering incorrectly. Pressing `O` switches to the full render with audio, at the cost of a short build pause whenever the playhead moves.
- **Rotated phone clips** — Phone footage plays, lays out, and exports upright, but the timeline filmstrip still draws frames sideways.
- **Document state** — `.fbro` documents save the edit and workspace state (selection, playhead, zoom, active stage), not previous measurement analyses or render reports.
- **Split undo history** — Undo is maintained in two separate histories: timeline/graph edits and Encode/Write settings. `Ctrl+Z` in one does not undo changes in the other.
