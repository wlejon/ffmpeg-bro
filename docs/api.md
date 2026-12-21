# The `bro.ffmpeg` API

Native JS host bindings exposed onto `bro.ffmpeg` by `src/native/bindings_*.cpp` (`ffmpeg-bro`, `supercut`, and `ffmpeg-bro-headless`). Capabilities are enumerated directly from the linked `libav*` libraries at runtime. For UI behavior, see [the manual](manual/README.md).

`bro.ffmpeg` is mounted in the main app realm only (not in worker realms).

## Binary & Build Metadata

| Property | Type | Description |
|---|---|---|
| `bro.ffmpeg.available` | `boolean` | Always `true` in `ffmpeg-bro` binaries |
| `bro.ffmpeg.linked` | `boolean` | Always `true` (`libav*` is linked in-process, not looked up on `PATH`) |
| `bro.ffmpeg.version` | `string` | Linked library versions (e.g. `"libavformat 62.x.x, libavcodec 62.x.x"`) |
| `bro.ffmpeg.configuration` | `string` | FFmpeg build `./configure` string |
| `bro.ffmpeg.hwaccels` | `string[]` | Build-time hardware device types (`av_hwdevice_iterate_types`) |
| `bro.ffmpeg.openOnStart` | `string \| null` | First media/document path passed on the command line (or `FFMPEG_BRO_OPEN`) |
| `bro.ffmpeg.openAllOnStart` | `string[]` | All media/document paths passed on the command line, in order |
| `bro.ffmpeg.imageExtensions` | `string[]` | Recognized still-image extensions for sequence grouping |
| `bro.ffmpeg.globPatterns` | `boolean` | Whether `image2` `pattern_type=glob` is compiled into this build |

### `bro.ffmpeg.hardware()`

Probes what hardware devices actually open on the current machine (unlike `hwaccels`, which lists build-time support). Cached after first call.

```js
bro.ffmpeg.hardware()
// -> [{ name: "cuda", present: true, pixelFormat: "cuda",
//       devices: ["0", "1"],                  // device indices (empty if not indexed)
//       decoders: ["h264", "hevc", "av1"],
//       encoders: ["h264_nvenc", "hevc_nvenc"],
//       filters: ["hwupload_cuda", "hwupload", "hwdownload"] },
//     { name: "amf", present: false, error: "..." }]
```

## Capabilities & Option Tables

Startup registries (asked directly of `libav*`):

| Property | Shape |
|---|---|
| `encoders` | `[{ id, label, longName, codecName, crf, preset, qp, tune, hardware, intraOnly, lossless, alwaysLossless, crfMin, crfMax, crfDefault, pixelFormats, presets, tunes, profiles, containers }]` |
| `audioEncoders` | `[{ id, label, sampleRates, channelCounts, lossless, containers }]` |
| `subtitleEncoders` | `[{ id, label, longName, textSub, containers }]` |
| `muxers` | `[{ name, label, longName, ext, extensions, mimeType, videoCodec, audioCodec, defaultVideo, defaultAudio, defaultSubtitle, subtitleCodec, subtitleCodecs, videoCodecs, audioCodecs, answersCodecs, noFile, globalHeader, noTimestamps, stills, device }]` |
| `demuxers` | `[{ name, longName, extensions, mimeType, noFile, device }]` |
| `decoders` | `[{ name, longName, type, hardware, experimental }]` |
| `protocols` | `{ input: string[], output: string[] }` |
| `devices` | `[{ name, longName, kind, direction }]` |
| `filters` | `[{ name, description, inputs, outputs, dynamicInputs, dynamicOutputs, timeline }]` |
| `bitstreamFilters` | `[{ name, codecs }]` (`codecs: []` means any codec) |
| `dispositions` | `string[]` (`"default"`, `"dub"`, `"forced"`, etc.) |

On-demand queries:

| Function | Returns |
|---|---|
| `encoderOptions(name)` | Option table `[{ name, help, type, unit, min, max, default, hasRange, values: [{ name, help, value }] }]` |
| `muxerOptions(name)` | Same option table shape |
| `demuxerOptions(name)` | Same option table shape |
| `decoderOptions(name)` | Same option table shape |
| `protocolOptions(name)` | Same option table shape |
| `filterOptions(name)` | Same option table shape |
| `bsfOptions(name)` | Same option table shape |
| `deviceSources(name)` | `{ ok, error, sources: [{ name, description, mediaTypes }] }` |
| `codecTags(container, codec)` | `string[]` of valid fourccs (first is default), e.g. `codecTags("mp4", "libx265") -> ["hev1", "hvc1"]` |
| `guessCodec(container, codec, kind)` | Default codec name guessed for muxer |

## Input Probing (`probe` & `probes`)

An input descriptor mirrors FFmpeg's pre-`-i` options:

```js
// Input object accepted by probe, probes.start, keyframes, cueTimes, cueText,
// data.reads.start, marks.reads.start, transcribe.reads.start, words.reads.start,
// inputs.define, and render.start().inputs[]:
{
  path, format, options, decoderOptions,
  hwaccel, hwaccelDevice, hwaccelOutputFormat,
  ss, t, to, itsoffset, streamLoop
}
```

Unknown keys in `options` or `decoderOptions` throw an error rather than being silently ignored. Unbounded inputs (`-loop 1`, `streamLoop: -1`, devices) report `duration: 0` unless `t` is set.

### Synchronous Probe

```js
bro.ffmpeg.probe(path)
bro.ffmpeg.probe(path, { format, options })
bro.ffmpeg.probe(input)
// -> { path,
//      format: { name, longName, duration, bitRate, size },
//      streams: [{ index, kind, codec, codecLong, tag, profile, bitRate,
//                  language, title, default, duration,
//                  // video: width, height, displayWidth, displayHeight, fps,
//                  //        pixFmt, sampleAspect, rotation,
//                  //        colorSpace, colorRange, colorPrimaries, colorTransfer
//                  // audio: sampleRate, channels, channelLayout, sampleFmt
//                  // subtitle: textSub }],
//      video, audio }
```

### Async Probe (URLs & Devices)

Runs `probe()` on a worker thread with an `AVIOInterruptCB` deadline (default `timeout: 10` seconds).

| Call | Behavior |
|---|---|
| `bro.ffmpeg.probes.start(path \| input, { timeout })` | Starts probe, returns `id` immediately |
| `bro.ffmpeg.probes.poll(id)` | Returns `{ state: "opening"\|"done"\|"failed"\|"stopped", opening, elapsed, timeout, stoppable, error, result }`, or `null` after a terminal state has been read once |
| `bro.ffmpeg.probes.cancel(id)` | Signals interrupt callback; next poll reports `"stopped"` (for devices with `stoppable: false`, use `forget`) |
| `bro.ffmpeg.probes.forget(id)` | Aborts and discards the entry immediately |

## Keyframes, Subtitle Cues & Sequences

| Call | Returns |
|---|---|
| `keyframes(input, { stream, from, to, max, ms })` | `{ stream, how: "index"\|"scan", complete, from, to, times: number[] }`. Default `ms: 500` bounds scans (`0` = no deadline). |
| `cueTimes(input, { stream, from, to, max, ms })` | `{ stream, complete, from, to, cues: [{ start, end, bytes }] }`. Packet-level (works on bitmap subtitles too); default `ms: 500`. |
| `cueText(input, { stream, from, to, max })` | `{ stream, codec, textSub, complete, from, to, header, cues: [{ start, end, text, raw }] }`. Bitmap tracks return `textSub: false` without opening a decoder. Default `max: 500`. |
| `sequences(paths)` | Groups numbered image files into `image2` sequence descriptors and standalone stills. |
| `frameNames(spec)` | Lists output filenames for a numbered sequence pattern. |
| `hasFramePattern(path)` | `boolean`: whether `path` contains a printf frame-number pattern. |
| `concatList(entries, opts?)` | Builds a concat demuxer list file. |
| `tempPath(name)` | Returns a temporary path for preview renders. |

## Expression Evaluation (`expr`)

Evaluates expressions with `libavutil`'s `av_expr_parse` / `av_expr_eval`:

```js
bro.ffmpeg.expr.evaluate("lerp(0,160,clip(t/2,0,1))", ["t"], [[0], [1], [2]])
// -> { ok: true, uses: ["t"], values: [0, 80, 160] }

bro.ffmpeg.expr.evaluate("(in_w-out_w)/2", ["t"], [])
// -> { ok: false, unknown: ["in_w", "out_w"], reason: "..." }
```

Does not throw on non-expressions. `NaN` and `±Infinity` serialize as `null`.

## Data Tracks (`data`), Acoustic Marks (`marks`), Transcription (`transcribe`, `words`)

All four use the async worker pattern (`start`, `poll`, `cancel`, `forget`).

### Data Tracks (`bro.ffmpeg.data`)

- `bro.ffmpeg.data.parsers()`: Returns registered fourcc parsers (currently `["gpmd"]`).
- `bro.ffmpeg.data.reads.start(input, streamIndex, { buckets, timeout })`: Default `buckets: 2000` (cap `20000`, larger values throw), `timeout: 120` s.
- `bro.ffmpeg.data.reads.poll(id)`: Returns `{ state, reading, elapsed, timeout, error, result }` (`null` after terminal state is read once).
  - `result`: `{ tag, device, streamIndex, t0, t1, buckets, packets, refused, refusal, series }`
  - `series[i]`: `{ key, name, units, component, components, samples, min, max, rate, scaled, lo, hi, mean, filled }` (`lo`/`hi`/`mean` are `Float32Array`, `filled` is `Uint8Array`).
- `bro.ffmpeg.data.reads.cancel(id)` / `forget(id)`

### Acoustic Marks (`bro.ffmpeg.marks`)

Decodes audio to mono 16 kHz and runs `brosoundml::SensorHub` natively on a worker thread (one read runs at a time process-wide).

- `bro.ffmpeg.marks.reads.start(input, { onsetRatio, onsetAbs, tonalMinPeriodicity, tonalFminHz, tonalFmaxHz, minRunSec, onsets, tonal, sound, timeout })`: Default `minRunSec: 0.1`, `timeout: 600` s.
- `bro.ffmpeg.marks.reads.poll(id)`: Returns `{ state, reading, elapsed, timeout, error, result }` (`null` after terminal state is read once).
  - `result`: `{ streamIndex, t0, t1, rate, win, hop, frames, onsets, tonalRuns, soundRuns, truncated, marks }`
  - `marks[i]`: `{ kind: "onset"\|"tonal"\|"sound", at, length, db, hz, periodicity, flux }`
- `bro.ffmpeg.marks.reads.cancel(id)` / `forget(id)`

### Segment Transcription (`bro.ffmpeg.transcribe`, Whisper)

- `bro.ffmpeg.transcribe.reads.start(input, { model, language, translate, device })`: `model` is required (directory containing `config.json`, `model.safetensors`, `vocab.json`, `merges.txt`). `language` defaults to `"en"`. `device` is `'cuda' | 'cpu' | 'metal'` (omit for best available).
- `bro.ffmpeg.transcribe.reads.poll(id)`: Streams growing `result: { streamIndex, duration, read, total, truncated, segments: [{ start, end, text }] }` while reading. Terminal answers persist until `forget(id)` is called.
- `bro.ffmpeg.transcribe.reads.cancel(id)` / `forget(id)`

### Word-Timed Transcription (`bro.ffmpeg.words`, Parakeet)

- `bro.ffmpeg.words.reads.start(input, { model, device })`: `model` is required (directory containing `config.json`, `model.safetensors`, `tokenizer.json`). English only.
- `bro.ffmpeg.words.reads.poll(id, { since })`: Streams growing `result: { streamIndex, duration, read, total, truncated, from, words: [{ start, end, text }] }`. Pass `since` (count already received) to avoid re-copying earlier words. Terminal answers persist until `forget(id)` is called.
- `bro.ffmpeg.words.reads.cancel(id)` / `forget(id)`

## Playback Sources (`inputs`, `views`, `output`)

Register virtual URLs that `<video src="...">` opens through `bro::video`'s in-process FFmpeg backend:

| Namespace | Calls | Purpose |
|---|---|---|
| `inputs` | `define(id, input)`, `token(id)`, `forget(id)` | Registers an `-i` input (forced demuxer, options, window) under a playback token |
| `views` | `define(id, { input, video, audio, shift }) -> { src, video, width, height, sourceWidth, sourceHeight, audio, sampleRate, channels }`, `forget(id)` | Filtered clip preview (`/@fx/<id>`). Settles immediately and throws on invalid filter chains. |
| `output` | `define(id, spec) -> "/@out/<id>/<range>"`, `settle(spec) -> { width, height, fps, start, length, graph }`, `levels(id) -> { running, heard, rate, channels: [{ name, truePeak, peak, rms }] }`, `forget(id)` | Live render output preview (`O`) with audio and per-channel true-peak metering (`levels()` clears on read). |

## Rendering (`render`)

Runs a single export job on a worker thread.

```js
bro.ffmpeg.render.start({
  path, format, width, height, fps, start, end,
  inputs: [ /* pre-`-i` input objects */ ],
  clips: [ /* timeline clips */ ],
  filterGraph, filterInputs,   // optional -filter_complex (stream: 'v' | 'a' | 's')
  videoCodec, audioCodec, audio,
  pixelFormat, scaler, colorspace, colorRange, faststart, title, sampleRate, channels,
  videoOptions: {}, audioOptions: {}, formatOptions: {},
  metadata: {}, chapters: [],
  forceKeyFrames, fieldOrder, threads, threadType, shortest,
  fpsMode: "cfr",              // "" | "cfr" | "vfr" (vfr requires filterGraph)
  keepTrying: { on, queueSize, waitSeconds, maxAttempts, dropOnOverflow, restartWithKeyframe },
  streams: [
    { kind: "video"|"audio"|"subtitle"|"data"|"attachment",
      source: "composite"|"mix"|"copy:0:1"|"decode:1:0"|"pad:label",
      copyFrom, copyTo, codec, options, metadata, language, disposition, tag, bsf,
      crf, bitrate, preset, pixelFormat, sampleRate, channels,
      forceKeyFrames, fieldOrder, threads, threadType }
  ],
  passes: [ /* optional multi-pass or multi-size overrides */ ]
})
```

- `bro.ffmpeg.render.poll(cursor?)`: Returns `{ state, running, progress, frames, totalFrames, openEnded, packets, elapsed, fps, bytes, pieces, path, stage, error, job, pass, passes, passLabel }`.
  - Pass `{ log: seq, meta: seq, max: 500 }` to also drain `log: [{ seq, job, at, level, severity, source, text }]`, `meta: [{ seq, job, at, stream, key, value }]`, and `cursor: { log, meta, logDropped, metaDropped }`.
- `bro.ffmpeg.render.cancel()`: Cancels the active render.

## Background Stream Copy (`fetch`) & Scrub Proxies (`proxy`)

Neither uses the single `render` job slot, so both can run alongside exports:

| Namespace | Calls | Notes |
|---|---|---|
| `fetch` | `start(spec, { label, soon }) -> id`, `list()`, `status(id)`, `stop(id)`, `clearFinished()` | Concurrent stream-copy queue (refuses specs requiring decode/compositing). Cancelled fetches close their container and keep partial files on disk. |
| `proxy` | `start({ path, input, height, label }) -> id`, `list()`, `status(id)`, `stop(id)`, `clearFinished()` | Serial all-keyframe H.264 Matroska proxy generator (hardware encoder first, never upscales). Closes file before publishing `done`. |

## Capture & Live Monitoring (`record`, `live`)

### Live Preview Sessions (`bro.ffmpeg.live`)

Runs without claiming the render/record job slot:

- `bro.ffmpeg.live.open({ sources, filterGraph, fps, audioSampleRate, audioChannels, includeAudio, scaler }) -> id`
- `bro.ffmpeg.live.pads(id)`: Returns `[{ name, device, sound, width, height, src }]` where `src` is `"/@live/<id>/<pad>"` for `<video>` elements.
- `bro.ffmpeg.live.levels(id)`: Returns `[{ name, heard, channels: [{ name, truePeak, peak, rms }] }]`. Clears on read (call once per frame).
- `bro.ffmpeg.live.close(id?)`: Closes one session or all sessions if `id` is omitted.

### Recording (`bro.ffmpeg.record`)

Shares the single render job slot and is polled via `bro.ffmpeg.render.poll()`:

- `bro.ffmpeg.record.start({ source | sources, filterGraph, path, format, videoCodec, audioCodec, videoOptions, streams, also, ... })`: Closes active `live` sessions before opening devices. Multiple `sources` require `filterGraph`. `also` writes additional simultaneous outputs off named graph pads or resized streams (duplicate paths are refused).
- `bro.ffmpeg.record.stop()`: Stops recording cleanly, writes the trailer, and reports `state: "done"` (not `"cancelled"`).
