[← The manual](README.md)

# Output

`Encode` (stage 5, key `E`) configures codecs, rate control, and quality (with A/B comparison across the bottom; see [Rendering](rendering.md)). `Write` (stage 6) configures container, stream list, destinations, and starts export.

## Encoders & Rate Control

All encoders and containers are enumerated directly from `libav*`:
- **Video**: `libx264`, `libx265`, AV1 (`libsvtav1` / `libaom`), VP9, ProRes, MJPEG, MPEG-4, plus hardware encoders (`nvenc`, `amf`, `qsv`, Apple VideoToolbox) when available.
- **Audio**: AAC, Opus, MP3, Vorbis, FLAC, PCM.
- **Start from**: Six filtered presets (web, small, HEVC, ProRes master, GPU, lossless).
- **Rate control**: Constant quality (`crf` / `cq` / Apple Silicon `global_quality` 1-100), Bitrate, Two-pass, Capped average, and Lossless. Hardware encoders do not support `-pass` (two-pass is hidden for them).
- **Target size**: Under Bitrate and Two-pass, typing a target file size computes the video bitrate from duration minus audio (leaving 3% for container overhead) and warns if bits-per-pixel falls below ~0.03.
- **Keyframes (`Force at`)**: `Off`, `Cut points` (live from timeline), `Times` (output seconds), or `Expression` (`n`, `t`, `n_forced`, etc.).
- **Advanced**: [Frame timing](#frame-timing), Field order (progressive / `tt` / `bb`), Threads (`-threads` / `-thread_type`), End at shortest (`-shortest`), and full searchable encoder option tables (`av_opt_set`). Unknown encoder options fail at render time.

## Frame timing

Controls `-fps_mode`:
- **Constant (`cfr`)**: Walks the render range at fixed output `fps` (`-r`).
- **Variable (`vfr`)**: Preserves timestamps emitted by a custom `filter_complex` graph (`fps`, `select`, `framestep`, `minterpolate`), dropping duplicate timestamps. Progress tracks time rather than frame count. Refused when there is no filter graph, for pure stream copy, for named-pad multi-stream renders, or for live capture.

## Which container

The muxer picker searches every linked `libavformat` muxer by name (`-f matroska`), description, and extension (e.g., searching `mkv` finds `matroska`), with category filters: **Fits**, **Files**, **Pictures**, **Streaming**, **Devices**.

Muxers that cannot report codec compatibility (like MPEG-TS) mark codecs *does not say* instead of hiding them. Full searchable muxer options (`movflags`, `hls_time`, etc.) appear beside the picker and reset when the muxer changes.

## Writing pictures

`image2` writes numbered sequences (`out%04d.png`, **A file per frame**) or a single still (`out.png`, **One picture**, `-update 1`), previewing the exact output filenames and `-start_number`.

- **Fastest single frame**: Right-click the program monitor and choose **Save this frame as a picture...**.
- **From Write**: Typing a `.png`/`.jpg`/`.bmp` filename switches to `image2` + **One picture** and snaps the render range to the playhead frame. For `image2`, the file extension selects the image codec.

## Where it goes

Write is laid out in three zones: destination/muxer across the top, stream list below, and the read-back + **Export** rail on the right.

Destination shapes (inferred from the muxer):
- **One file**: Single local file.
- **Set of files**: `image2`, `segment`, `hls`, `dash` (reports piece count as files open).
- **Stream**: Protocol URL (`rtmp://`, `srt://`, `udp://`, etc.) with protocol option table beside muxer options.
- **Several at once**: `-f tee` (see below).

Warnings catch `+faststart` on non-seekable streams and keyframe intervals longer than segment durations.

## When the destination goes away

For URL destinations, **If it drops · Keep trying** wraps the muxer in FFmpeg's `fifo` pseudo-muxer (`-f fifo -fifo_format <muxer> -format_opts ...`):
- **Queue**: Packet buffer size.
- **Wait**: Reconnect delay in seconds.
- **Give up after**: Max attempts (blank = unlimited).
- **When it fills**: **Drop** or **Drop, resume on a keyframe**.

Blocking mode is omitted so **Stop** always works. Reconnection counts appear in the report. Does not apply to `tee` directly (wrap individual `tee` rows with `f=fifo` and `fifo_format=` instead).

## Several destinations at once

`-f tee` writes one encode to multiple muxers/destinations (e.g., local Matroska + RTMP stream). Rows build and preview the escaped `-f tee` argument automatically.

## The same edit, written twice

**Also write** on Write runs multiple sequential encodes of the same edit (e.g., 1080p master + 720p proxy) in one job, each composited at its own resolution and aspect ratio. Duplicate paths and no-op versions trigger warnings.

## What is in the file

The stream list holds one row per output stream (`+ Video`, `+ Audio`, `+ Subtitle`, `+ Attachment`; `×` removes any row, including video for audio-only output). Unfed streams (such as audio mix with silent video) stay visible and note they will not be written.

Expand a row (`▸`) for tabs: **Span / Cues**, **Naming** (language, title, fourcc tag), **Flags** (dispositions), **Metadata**, and **Packets** (ordered bitstream filter chain). Closed tabs show active counts (`Flags · 2`, `Packets · 1`). Chapters and file metadata appear above the stream list.
