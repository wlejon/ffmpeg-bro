[← The manual](README.md)

# How playback works

## Opened with one file: the player

Launching `ffmpeg-bro movie.mkv` (or opening one media file from the file manager) starts in player mode: picture, scrub bar, and transport, playing immediately. Opening a `.fbro` document or multiple files opens the editor.

- Click the picture to play/pause; double-click for fullscreen.
- No waveform or filmstrip is read until you open the editor.
- Nothing is unsaved, so closing the window does not prompt.
- Audio-only files show the filename and level meter.
- Dropping another single file (or `Ctrl`+`O`) replaces playback; dropping multiple files or a `.fbro` opens the editor.
- Files 5 minutes or longer resume where you left off (with a brief **Start over** button), unless stopped within 30 s of the start or end.
- Press **Edit** (`E`) to enter the editor on the same clip while playback continues. Player shortcuts are listed in [Keyboard](keyboard.md#the-player).

## In-process decoding

There is no proxy transcode, intermediate file, or subprocess. `libavcodec` decodes directly at full quality (including 10-bit HDR, 4:2:2, 4:4:4 ProRes, and RGB screen captures).

- **Rotation**: Display matrix quarter-turns (e.g., phone recordings) play and export upright. Non-90-degree angles are ignored.
- **Generator clips**: `color`, `testsrc`, `smptebars`, etc. play on the timeline but cannot seek to an exact frame when scrubbing (press `O` for exact frames). Generators never act as the master clock when a file clip is under the playhead.
- **Bounded residency**: Large projects keep decoders open only near the playhead. Waveforms and filmstrips persist once read, and background reads appear beside the clip count.
- **Smooth cuts**: Playback builds the export render source in the background and switches over once ready, keeping audio and video synchronized across cuts. Clicking the timeline while playing jumps immediately via the clip decoders while the render source rebuilds.
- **Audio-only clips**: `.mp3`, `.wav`, `.m4a`, etc. lay out on the timeline, mix normally, and export audio-only if no video clips are present. Frame stepping (`←`/`→`) across audio-only stretches moves clip to clip.

## The output, instead of the clips

`O` (or **Render** under the viewer) displays the live export render on the program monitor without encoding or writing a file.

Use `O` when clips view cannot represent the edit:
- **Graph-generated sources** (`testsrc`, `color`, `movie` nodes on [Graph](graph.md)) with no timeline clip.
- **Whole-canvas filters** (such as post-composite subtitle burn-ins).
- **Downstream resizes** placed below clip placement (clips view shows an `fx` badge instead; see [A filter in the viewer](graph.md#a-filter-in-the-viewer)).

Behavior while `O` is active:
- Acts as the playback clock and stops at the end of the render range.
- Moving the playhead rebuilds the render source from the new position (clips view shows briefly while rebuilding).
- Plays the finished audio mix (`-af`, `loudnorm`, `amix`) and mutes individual clip elements.
- Drops video frames to keep audio real-time when falling behind (except `filter_complex` graphs, where libavfilter stalls audio too).
- Displays libavfilter build errors directly on the stage rather than showing black.

## The cues, over whichever picture it is

`T` (or **Subtitles**) overlays the output's [soft subtitle tracks](subtitles.md#a-soft-track-on-the-monitor-as-the-cues-it-is) as plain unstyled text over either clips view or render view.

## The meter beside the picture

The A1 timeline lane shows pre-analyzed clip levels (turning orange with **A1 over** where the sum exceeds full scale). The vertical meter beside the viewer measures live output level on the same dB scale:

- **`output` (`O` on)**: Per-channel true peak of the render's own mix (matching the output channel count, e.g., 1 bar for mono, 6 for 5.1), measured across every audio block.
- **`monitor` (`O` off)**: Stereo sample peak of the system mixer output. Press `O` before trusting levels for export.

Peak hold numbers and the latching `over` indicator clear on click.
