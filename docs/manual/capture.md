[← The manual](README.md)

# Capture

`D` (stage 1) watches and records live devices (screens, cameras, microphones, and `lavfi`), individually or composited through a graph.

Activating a device adds it as an `-i` input (visible on [Sources](sources.md) and in the [Graph](graph.md) source list). Clicking `×` releases it from both Capture and Sources. Devices cannot be placed on the timeline (they cannot seek); record first, then click **Add to timeline**.

Device probes run asynchronously on a worker thread (`Opening · Xs of 10`). **Stop waiting** stops the UI from waiting while the OS driver finishes in the background. Use **Rescan** to re-enumerate hardware sources (`dshow`, etc.).

## Layout

Three columns:

1. **What to capture**: Lists `libavdevice` inputs (`dshow`, `gdigrab`, `vfwcap`, `lavfi` on Windows; platform-specific on Linux/macOS) plus enumerated sources underneath. Selecting a camera and microphone together creates one `-i` (`video=Cam:audio=Mic`).
2. **Cards, preview & Record**: One live preview card per activated device (badged `0`, `1`, ... matching `[0:v]`/`[0:a]`), with **Source**, **Stop after** (`-t`), and drag-to-select region (for screen grabbers supporting `offset_x`, `offset_y`, `video_size`, clamped to screen bounds). Below the cards: live composite preview from the Graph, one-line graph summary, and **Record**.
3. **Output & device options**: Destination, container, codecs, quality, length (shortest active `-t`, or open-ended until stopped), and the focused device's full `AVClass` option table (`video_size`, `framerate`, `draw_mouse`, `rtbufsize`, etc.). Unknown keys stop the open.

## Live Sessions & Audio Monitoring

- **One open per device**: A live session opens each device once and exposes pads (`in0`, `in0:a`, `vout`, `aout`) to `<video>` elements and meters.
- **Per-channel true-peak meters**: Drawn on the same `-60` to `+6` dBFS scale as A1 and the program monitor, with fast bar, slow peak mark, peak hold number, and latching `over` light (click to clear).
- **Listen**: Monitors one audio pad at a time through the default system output (starts muted/off). When active, the panel warns if live microphone inputs are open (no automatic ducking or gating).
- **Recording teardown**: Starting a recording tears down the live session first so the recording opens each device cleanly. Only one render or recording runs at a time.

## Graph Composition

Single devices can be recorded with or without a graph. Multiple devices **require** a graph on the Graph stage, and every stream of every input must be consumed by a pad. By default, recording writes `vout`/`aout`; adding custom named outputs on Graph exposes a **Picture from** picker on Capture.

## A file in the graph

Overlay a title card, logo, or video file over a live capture by adding a **`movie`** filter node on the Graph stage and wiring it into an `overlay` beside `[0:v]`:
- Pulled one frame per output frame in step with the device.
- `overlay`'s default `eof_action=repeat` holds a still image for the entire recording (`endall` or `pass` are ordinary `overlay` options).
- Escape Windows drive colons inside `movie` arguments: `'D\:/shots/card.png'`.
- `movie` does not carry `-i` options (`-probesize`, `-ss`, `-t`, `-loop`, protocol options). Such files still appear under **Opened by the graph** on [Sources](sources.md).

## Streaming it out

**Save to** accepts protocol URLs (`rtmp://`, `srt://`, `udp://`) directly and shows a **Protocol** row indicating whether the scheme is linked. While streaming, progress shows elapsed time, frames, and bytes sent.

## Recording and streaming at once

Selecting **several destinations (tee)** under **Container** turns **Save to** into a destination list (muxer + target per row), building `-f tee` automatically so one encode writes to both a local file and a stream.

## More than one file out of one recording

**Also write** records multiple simultaneous outputs from one capture pass, each picking its own destination, container, and graph output pads (for example, recording both `[vout]` and a cropped `[left]` branch at once):

| Mechanism | Behavior |
|---|---|
| `-f tee` | One encode, multiple wrappers/destinations |
| Write stage **Also write** | Multiple sequential encodes of a timeline edit |
| Capture stage **Also write** | Multiple concurrent encodes of one live capture pass |

Duplicate destination paths (or overwriting an open input) are refused. For a different output size, insert a `scale` node and named output on the Graph stage.

Stopping an open-ended recording closes the container cleanly and reports `done` (not `cancelled`).
