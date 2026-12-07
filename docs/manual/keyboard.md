[← The manual](README.md)

# Keyboard

Every key in `ffmpeg-bro`. The [supercut application](supercut.md) is a separate
window with a much shorter list of its own, at the end of that part.
The [player](playback.md#opened-with-one-file-the-player) has [its own](#the-player).

| Key | Action |
|---|---|
| `Space` | play / pause |
| `←` `→` | step one frame (hold `Shift` for one second) |
| `J` `L` | shuttle down / up through the speed list |
| `K` | pause |
| `Home` `End` | go to start / end |
| `M` | mute |
| `F` | fullscreen (`Esc` leaves) |
| `+` `-` `0` | zoom the timeline in / out / to fit |
| `C` | crop handles on the picture (`Esc` leaves) |
| `S` | split the selection at the playhead |
| `Q` `W` | trim the clip under the playhead to it — `Q` takes off the head, `W` the tail — and close up behind it |
| `Alt`+`←` `Alt`+`→` (or `<` `>`) | the playhead to the [keyframe](timeline.md#keyframes) before / after it, where a lossless cut can begin |
| `V` `B` `Y` `X` | what a drag on a clip does: select, ripple, slip, rate |
| `/` | [find](find.md) a word, or a stretch of talking, in a corpus |
| `Alt` | while dragging: the other reading of whatever the bar is showing |
| `G` | grid / stacked layout |
| `O` | the output on the monitor instead of the clips |
| `T` | the output's [soft subtitle tracks](subtitles.md#a-soft-track-on-the-monitor-as-the-cues-it-is) over the picture, as the cues they are |
| `E` | the Encode stage (`Esc` goes back to the edit) |
| `D` | the Capture stage — a device, watched and recorded |
| `I` | the Sources stage — what is actually in the files |
| `R` | what the render said — messages and what filters measured |
| `N` | the Graph stage — the edit as a filtergraph (`0` fits it) |
| `1`–`6` | jump directly to stage 1–6 (Capture, Sources, Compose, Graph, Encode, Write) |
| `[` `]` | one step back / forward along the pipeline |
| `Space` `←` `→` | on the Encode stage: play / pause and step the comparison |
| `Ctrl`+`A` | select every clip (`Esc` narrows back to one) |
| `Ctrl`+`S` | save the document (`Ctrl`+`Shift`+`S` to save it somewhere else) |
| `Ctrl`+`O` | open a document, or add a media file to this one |
| `Ctrl`+`N` | start a new one |
| `Ctrl`+`Z` | undo (`Ctrl`+`Shift`+`Z` or `Ctrl`+`Y` to redo) |
| `Delete` / `Backspace` | remove the selection (`Shift` closes the space it leaves) |

## The player

When ffmpeg-bro is opened with one file it is a
[player](playback.md#opened-with-one-file-the-player), and these are its keys;
every other key does nothing until the editor is opened.

| Key | Action |
|---|---|
| `Space` `K` | play / pause |
| `←` `→` | five seconds back / ahead (`Shift`: one second) |
| `J` `L` | ten seconds back / ahead |
| `,` `.` | one frame back / ahead |
| `↑` `↓` | volume |
| `M` | mute |
| `F` | fullscreen (`Esc` leaves) |
| `Home` `End` | start / end |
| `E` | the editor (as **Edit** does) |
