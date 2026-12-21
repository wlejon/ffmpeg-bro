[← The manual](README.md)

# Sources

`I` (stage 2) manages **inputs** (`-i`): local files, URLs, image sequences, concat lists, and devices. Adding an input and placing it on the timeline (**Use on the timeline**) are separate actions.

## Layout

Three columns:

1. **Input list**: Numbered as `-i` inputs, showing path/URL, active FFmpeg input flags (`-f`, `-probesize`, `-ss`), and usage state (`unused`, `2 clips`, `recording`, `in the graph`, `written`, `read by the graph`). Underneath, **Opened by the graph** lists `movie` filters opened directly inside `libavfilter`, with an option to promote them to `-i` inputs.
2. **Input details**:
   - **From**: File path or protocol URL (`https`, `srt`, `rtmp`, `udp`, `tcp`, etc.). URLs show an **Over** row indicating whether the protocol is linked.
   - **Adding inputs**: Type a path/URL, click **Browse...**, or drop media files anywhere on the stage.
   - **Join mode**: Displays a banner counting selected inputs to join end-to-end, with a cancel `✕` button.
   - **Read as**: Probed demuxer, **Change...** to force any linked demuxer, and **Auto** to reset.
   - **Window**: Dual-handle range bar plus **Start at** (`-ss`), **Stop at** (`-t`/`-to`), **Delay by** (`-itsoffset`), and **Repeat** (`-stream_loop`, `-1` = forever, requiring **Stop at** for a finite length). Input `-ss` shifts the input's zero rather than trimming a clip.
   - **What came back**: Container summary and one line per stream (`V0 h264 1920x1080 ...`), re-probed whenever input options change.
   - **Actions**: **Use on the timeline** (shows why if disabled: device, unheld still, unbounded loop, probe failed, still connecting), **Re-probe**, and **Remove** (shows what references the input if blocked).
3. **Options & Decoding**:
   - **Demuxer / protocol options**: Enumerated from `AVClass` (plus protocol options for URLs). Unknown keys fail with the key named.
   - **Decoder options**: Per-codec private options (`-skip_frame`, etc.) applied to both playback and export. Unknown keys are refused before rendering.
   - **Decode on (`-hwaccel`)**: Picker of devices present on this machine (see [The card](card.md)). Unavailable device indices from a `.fbro` file are preserved and flagged rather than silently changed.

Dropping the same unmodified file twice reuses the existing input; if options were customized on it, a new input is created.

## While it is connecting

Local files probe synchronously in ~1 ms. URLs and devices probe asynchronously on a background thread with a 10-second deadline:

- **URLs**: Show `Connecting · Xs of 10` with **Stop**, which triggers libav's interrupt callback and aborts within ~100 ms (`stopped`).
- **Devices**: Show `Opening · Xs of 10` with **Stop waiting**, which stops the UI from waiting while the OS driver finishes in the background. Devices cannot be placed on the timeline because they cannot seek; use [Capture](capture.md) to watch and record them.

## Reading a data track

Under **Reading it** on the Sources stage, deep reads can be started on demand:
- **Sound marks** (`bro.ffmpeg.marks`): Extracts audio onsets, tonal runs, and voice-band energy onto the timeline's Marks lane.
- **Speech transcription** (`bro.ffmpeg.words` / `bro.ffmpeg.transcribe`): Runs Parakeet (or a chosen Whisper folder) for segment search.
- **Data tracks** (`bro.ffmpeg.data`): Parses GoPro `gpmd` telemetry tracks into decimated series for the timeline's [Data lane](timeline.md#the-data-lane). Unsupported fourccs (`tmcd`, `fdsc`, `mebx`) are refused by name.

## An input that is not one file

Assembled inputs use standard demuxer options printed before `-i`:

- **Image sequences (`image2`)**: Dropping a folder or set of numbered frames groups them automatically:
  - Uses the **last** run of digits (`shot2_0007.png` = frame 7 of `shot2_`).
  - A single file is a still, not a sequence.
  - Zero-padded runs (`007` vs. `0007`) stay separate; unpadded runs (`plate1`..`plate12`) group as `%d`.
  - Gaps are reported rather than silently skipped.
  - Folders are scanned one level deep; only extensions recognized by `libavformat` participate.
  - Set **Rate** (`-framerate`), **First number** (`-start_number`), and **Named by** (`-pattern_type`; `glob` is disabled if not compiled into `libavformat`).
- **Stills**: Opened as `-loop 1` with **Hold for** (`-t`), because a single image has zero duration.
- **Concat demuxer (`Join...`)**: Writes a concat list file opened as `-f concat -safe 0` with per-entry durations. Distinct from the `concat` filter (which joins decoded streams in Graph) and from timeline edits (which composite clips end-to-end).
