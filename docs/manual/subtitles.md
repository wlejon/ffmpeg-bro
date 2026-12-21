[← The manual](README.md)

# Subtitles

Three separate mechanisms handle subtitles:

| Mode | Mechanism |
|---|---|
| **Track beside the picture** | Output subtitle stream (`+ Subtitle` on Write), toggleable in players |
| **Burned into the image** | `subtitles=` filter on Graph (text tracks via `libass`), or `overlay` from a `cues` pad (bitmap tracks) |
| **File on its own** | Subtitle-only render to extract or convert formats (`.srt`, `.vtt`, `.ass`) |

Soft tracks can also be previewed as plain text over the monitor: [A soft track on the monitor](#a-soft-track-on-the-monitor-as-the-cues-it-is).

## A file of cues is an `-i`

Adding an `.srt`, `.vtt`, or `.ass` on Sources creates an ordinary `-i` input (identified from `libavformat`'s probed streams, not file extension). Demuxer options and `-ss` apply normally. Subtitle-only inputs cannot be placed on the timeline; they show as used once referenced by a Write stream row or a Graph node.

## A track beside the picture

`+ Subtitle` on Write adds a stream row with one carry/convert control:

- **Carry (`-c:s copy`)**: Copies packets losslessly when the output container supports the input codec (e.g., `.ass` into Matroska).
- **Convert (`-c:s <codec>`)**: Decodes and re-encodes into a codec the container accepts (e.g., `mov_text` in MP4).

Bitmap tracks (`dvdsub`, `hdmv_pgs_subtitle`) cannot be converted to text (no OCR) and cannot be burned via `libass`; they can be carried into compatible containers or [drawn as bitmaps](#drawing-them-when-they-are-pictures).

**Window (`From` / `To`)** behaves differently for carry vs. convert:
- **Convert**: Keeps cues by start time; a cue already on screen at `From` is dropped, and `From` is output time 0.
- **Carry**: Seeks backward to the cue at or before `From`; that cue's timestamp becomes output time 0.

The row displays cue spans and decoded cue text (stripping ASS override codes like `{\i1}`) with **Snap** / **Start at** buttons. Bitmap tracks display cue times and snap normally, with a notice that bitmap cues have no readable text.

## Burning them in

Two buttons target two different clocks:

- **Burn it into the picture** (on a subtitle input in Sources): Inserts a `subtitles=` filter over the **whole canvas** on the Graph stage (for cues timed to the finished program).
- **Burn in** (on a clip's Properties panel): Inserts `subtitles=` early in that clip's own chain on the **file's clock** (visible immediately in the viewer).

Both create ordinary editable nodes on the Graph stage. Windows paths are escaped and quoted automatically (`subtitles=filename='D\:/media/cues.srt'`). For bitmap tracks, **Draw cues** replaces **Burn in**.

## Drawing them, when they are pictures

Inputs with bitmap subtitle tracks (`dvdsub`, `hdmv_pgs_subtitle`) expose an orange **cues** socket on the Graph stage. Wiring it into an `overlay` (or clicking **Draw cues** on a clip) composites the bitmap cues via FFmpeg's `sub2video` path:

- Cues appear and clear at their exact timestamps.
- Cue coordinates use the subtitle stream's (or source video's) own dimensions, not the output canvas size.
- Clips view cannot show two-input overlays; press `O` to preview the render.
- Text subtitle tracks are refused on the bitmap `cues` pad (use `subtitles=` instead).

## Out on its own

A render with only a subtitle stream has no canvas or frame clock. Select a subtitle muxer (`srt`, `webvtt`, `ass`) on Write to extract or convert a track directly.

## A soft track on the monitor, as the cues it is

**Subtitles** (`T`) under the monitor draws the output's soft subtitle tracks as plain unstyled text at the bottom of the canvas (matching the carry/convert window rules and render range). It does not imitate player styling; burn subtitles in for fixed fonts and positions. Bitmap tracks show a notice line when a cue is active (see [Not yet](not-yet.md)).

## A font travelling with the text

ASS tracks reference external font names. Add font files as **attachment streams** (`-attach`) on Write when targeting Matroska; an ASS row without an attachment displays a reminder.
