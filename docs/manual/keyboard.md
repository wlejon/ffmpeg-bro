[← The manual](README.md)

# Keyboard

Shortcuts for `ffmpeg-bro`. The [supercut application](supercut.md) has its own shorter table at the end of that page. The standalone [player](playback.md#opened-with-one-file-the-player) has [its own table](#the-player).

## Workbench

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `←` `→` | Step one frame (`Shift` for one second) |
| `J` `L` | Shuttle down / up through the speed list |
| `K` | Pause |
| `Home` `End` | Go to start / end |
| `M` | Mute |
| `F` | Fullscreen (`Esc` leaves) |
| `+` `-` `0` | Zoom the timeline in / out / to fit |
| `C` | Crop handles on the picture (`Esc` leaves) |
| `S` | Split the selection at the playhead |
| `Q` `W` | Ripple-trim the clip under the playhead (`Q` head, `W` tail) and close the gap |
| `Alt`+`←` `Alt`+`→` (or `<` `>`) | Jump to the [keyframe](timeline.md#keyframes) before / after the playhead |
| `V` `B` `Y` `X` | Drag tool mode: select, ripple, slip, rate |
| `/` | [Find](find.md) a word or stretch of speech in a corpus |
| `Alt` | While dragging: alternate behavior of the active tool |
| `G` | Toggle grid / stacked layout |
| `O` | Toggle render output on the monitor instead of clips |
| `T` | Toggle [soft subtitle tracks](subtitles.md#a-soft-track-on-the-monitor-as-the-cues-it-is) over the picture |
| `E` | Encode stage (`Esc` returns to Compose) |
| `D` | Capture stage (watch and record devices) |
| `I` | Sources stage (inspect inputs and streams) |
| `R` | Report drawer (libav messages and filter measurements) |
| `N` | Graph stage (`-filter_complex`; `0` fits view) |
| `1`-`6` | Jump directly to stage 1-6 (Capture, Sources, Compose, Graph, Encode, Write) |
| `[` `]` | Step back / forward along the pipeline |
| `Space` `←` `→` | On the Encode stage: play / pause and step the A/B comparison |
| `Ctrl`+`A` | Select every clip (`Esc` narrows back to one) |
| `Ctrl`+`S` | Save document (`Ctrl`+`Shift`+`S` saves as) |
| `Ctrl`+`O` | Open a document, or add a media file |
| `Ctrl`+`N` | New document |
| `Ctrl`+`Z` | Undo (`Ctrl`+`Shift`+`Z` or `Ctrl`+`Y` to redo) |
| `Delete` / `Backspace` | Remove selection (`Shift` closes the gap) |

## The Player

When `ffmpeg-bro` is opened with a single media file it starts in [player mode](playback.md#opened-with-one-file-the-player). Other workbench keys are inactive until **Edit** (`E`) is pressed.

| Key | Action |
|---|---|
| `Space` `K` | Play / pause |
| `←` `→` | Seek 5 seconds back / ahead (`Shift`: 1 second) |
| `J` `L` | Seek 10 seconds back / ahead |
| `,` `.` | Step one frame back / ahead |
| `↑` `↓` | Volume |
| `M` | Mute |
| `F` | Fullscreen (`Esc` leaves) |
| `Home` `End` | Start / end |
| `E` | Open the editor (same as **Edit**) |
