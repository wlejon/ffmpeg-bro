# ffmpeg-bro

[![CI](https://github.com/wlejon/ffmpeg-bro/actions/workflows/ci.yml/badge.svg)](https://github.com/wlejon/ffmpeg-bro/actions/workflows/ci.yml)
[![CodeQL](https://github.com/wlejon/ffmpeg-bro/actions/workflows/codeql.yml/badge.svg)](https://github.com/wlejon/ffmpeg-bro/actions/workflows/codeql.yml)
[![Nightly](https://github.com/wlejon/ffmpeg-bro/actions/workflows/nightly.yml/badge.svg)](https://github.com/wlejon/ffmpeg-bro/actions/workflows/nightly.yml)
[![Download nightly](https://img.shields.io/github/v/release/wlejon/ffmpeg-bro?label=download%20nightly)](https://github.com/wlejon/ffmpeg-bro/releases/latest)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

A friendly GUI for FFmpeg built on the [bro](https://github.com/wlejon/bro) engine: open media, inspect what is inside, play at full quality through the real decoder, cut on a timeline, filter through a node graph, and export.

Pre-alpha, released via nightlies for Windows, Linux, and macOS. Windows is used daily; Linux and macOS builds are backed by the nightly CI pipeline.

## Highlights

- **In-process playback** — `libavcodec` decodes directly across all CPU cores with no proxy transcode, intermediate files, or subprocesses.
- **Full FFmpeg surface** — 350+ demuxers, 180+ muxers, 500+ filters, and all linked protocols enumerated directly from `libav*`.
- **Multi-track timeline** — Filmstrips, waveforms, trim, split, snap, drag-to-restack, and a synchronized grid layout.
- **Node filtergraph** — Edit `-filter_complex` visually, preview any node through the real render engine, and map named output pads to multiple streams.
- **Honest exports & command bar** — Per-stream codecs, stream copy with keyframe costs, subtitles, two-pass, streaming URLs/`tee`, live render preview (`O`), and the exact copyable `ffmpeg` command.
- **Capture, measurement & search** — Screen/camera/mic capture, `cropdetect`/`ebur128`/PSNR/SSIM/VMAF plots with A/B preview, measured GPU vs. CPU info, and word-level transcript search (`/`).

## The `supercut` Companion App

The build also ships `./build/Release/supercut`, a single-window editor sharing `ffmpeg-bro`'s clips, render engine, and `.fbro` documents for cutting speech out of long recordings:

- **Fetch & transcribe** — Pull past broadcasts (with resume) or index a local folder in place, then transcribe on GPU via `brotensor` / `brosoundml` (~81× realtime on an RTX 4090).
- **Compact self-contained cuts** — Adding a moment stream-copies it with 10 s handles on either side so a mix carries its own compact footage rather than entire multi-hour recordings.
- **Direct cards & Line tab** — Four non-modal card gestures (reorder, trim, slip, speed), plus a Line tab that assembles sentences word-by-word snapped to measured acoustic attacks.

See [docs/manual/supercut.md](docs/manual/supercut.md) and [`tools/README.md`](tools/README.md) for full details and batch CLI commands.

## Installing

Grab the [latest nightly](https://github.com/wlejon/ffmpeg-bro/releases/latest) for your platform and unzip it. FFmpeg is linked directly into the binary with nothing else to install.

Windows binaries are code-signed; on macOS, clear quarantine with `xattr -dr com.apple.quarantine` on the folder. GPU backends (CUDA on Windows/Linux, Metal on macOS) are compiled in; optional Parakeet speech weights for `supercut` are fetched on demand via **Get model** or pointed to via **Model…**.

## Building

Requires a C++20 compiler (Visual Studio 2022 on Windows), [CMake 3.24+](https://cmake.org), and [vcpkg](https://vcpkg.io). Set `VCPKG_ROOT` (or pass `-DCMAKE_TOOLCHAIN_FILE=<vcpkg>/scripts/buildsystems/vcpkg.cmake`); `bro` is resolved from `../bro` or fetched at configure time.

```bash
git clone https://github.com/wlejon/ffmpeg-bro
cd ffmpeg-bro
cmake -B build
cmake --build build --config Release
./build/Release/ffmpeg-bro [--new-instance] [media-file | document.fbro] ...
```

Passing one media file opens the player, two open end-to-end in the editor, and three or more open as a grid. Single-instance handoff is on by default (`--new-instance` forces a separate window; `--help` prints usage).

On Linux and macOS with a prebuilt sibling `../bro/build-release` and system FFmpeg (`pkg-config`; FFmpeg 7.1 or newer, which configure checks), link shared `libbro` directly (or pass `-DFFMPEG_BRO_STATIC_ENGINE=ON` to link `libbro` statically):

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -Dbro_DIR=../bro/build-release
cmake --build build
```

Even with single-config Ninja, executables land in `build/<Config>/` (`./build/Release/ffmpeg-bro`, `./build/Release/supercut`, and `./build/Release/ffmpeg-bro-headless`) alongside the native C++ test binaries. See [docs/architecture.md](docs/architecture.md) for vcpkg caching, speech model lookup paths, and component details.

## Testing

```bash
cmake --build build --config Release && ctest --test-dir build -C Release
```

`ctest` generates deterministic fixture media and runs both native and UI suites against it. Individual suites can also run against real files; see [docs/manual/testing.md](docs/manual/testing.md).

## Common Shortcuts

| Key | Action |
|-----|--------|
| `Space` / `J` `K` `L` / `←` `→` | Play/pause, shuttle speed, step frame (`Shift` = 1 s) |
| `S` / `C` / `G` | Split at playhead / crop handles / grid vs. stacked layout |
| `O` / `/` | Render output on monitor / search transcript corpus |
| `I` `D` `N` `E` `R` | Jump to Sources, Capture, Graph, Encode, or Render Report |
| `Ctrl+S` `Ctrl+O` `Ctrl+Z` | Save, open, undo (`Ctrl+Shift+Z` redoes) |

Full shortcut tables for both `ffmpeg-bro` and `supercut` live in [docs/manual/keyboard.md](docs/manual/keyboard.md).

## Documentation

- [Architecture & Technical Overview](docs/architecture.md) — Binaries, pipeline architecture, supercut workflow, build details, and summary of known limitations.
- [The Manual](docs/manual/README.md) — Stage-by-stage reference: playback, capture, sources, timeline, filtergraph, output, subtitles, rendering, hardware, and `.fbro` documents.
- [Supercut Application](docs/manual/supercut.md) — Dedicated speech-cutting window, four card gestures, Line tab, and batch CLI ([`tools/README.md`](tools/README.md)).
- [Keyboard Shortcuts](docs/manual/keyboard.md) — Complete shortcut reference.
- [Known Limitations ("Not yet")](docs/manual/not-yet.md) — Complete, honest inventory of what is not implemented yet.
- [Use Cases](docs/usecases/README.md) — End-to-end scripted workflows and timing measurements.
- [`bro.ffmpeg` API](docs/api.md) — Native JS host surface for headless scripts and test suites.

## License

**GPL-3.0-or-later** — see [LICENSE](LICENSE). Because FFmpeg's best encoders (`x264`, `x265`, …) are GPL, this application adopts GPLv3 to ship FFmpeg's full feature set rather than an LGPL subset.

The underlying [bro](https://github.com/wlejon/bro) engine and its acoustic/speech libraries (`brotensor`, `brolm`, `brosoundml`) are MIT, contain no FFmpeg, and ship no model weights. `libav*` is linked only into this binary and connects to `bro` through codec-agnostic interfaces.
