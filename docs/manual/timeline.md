[← The manual](README.md)

# The timeline

## Lanes

- **V1, V2, ...**: Video filmstrips (upright portrait slots for rotated clips). Dragging a clip into the empty top lane creates a new track. Each lane has a [sync lock](#the-sync-lock) padlock.
- **A1**: Summed mix waveform (peak envelope over RMS body) in dBFS from `-60` to `+6` with a dashed 0 dBFS line. Over-scale columns highlight orange (**A1 over**). Muted clips draw dimmed and outside the sum.
- **When**: Appears when filters have `enable=` spans; see [The When lane](#the-when-lane).
- **Data**: Appears when a `gpmd` telemetry track has been read on Sources; see [The Data lane](#the-data-lane).
- **Marks**: Appears when acoustic marks (`onset`, `tonal`, `sound`) have been read on Sources, with `,` / `.` navigation and cut snapping.

Filmstrips and waveforms decode off the UI thread. Local files read whole; remote URL inputs read on demand for the visible window (leaving unread stretches blank and showing **zoom in to read the sound** when zoomed far out).

## Navigation & Editing

- **Zoom & pan**: Mouse wheel zooms around the pointer; trackpad swipe or `Shift`+wheel pans; `+`, `-`, `0` (`Fit`) zoom; playback follows the playhead until you pan manually.
- **Right-click**: Context menus on clips, empty lanes, ruler, track names, viewer pictures, and Sources items (showing keyboard shortcuts where assigned).
- **Dropping files**: 1-2 files append sequentially; 3+ files stack on separate tracks at time 0 and switch the canvas to **Grid** (`G`).
- **Selection**: Click clip/picture, `Ctrl`/`Shift`-click to multi-select, `Ctrl`+`A` all, `Esc` narrow to one. `Delete`/`Backspace` deletes (with `Shift` ripples the gap closed).

### Drag Modes (`V`, `B`, `Y`, `X`)

| Mode | Key | Behavior |
|---|---|---|
| **Move** | `V` | Drag body to move (snaps to start, playhead, clip edges; slides same-track overlaps); drag ends to trim |
| **Ripple** | `B` | Drag ends and shift everything later on the track (or all [locked tracks](#the-sync-lock)) |
| **Slip** | `Y` | Drag body to slide source footage inside a fixed timeline window (right = earlier footage) |
| **Speed** | `X` | Drag ends to stretch/compress playback speed (`0.05x` to `20x`) |

Holding `Alt` inverts the active mode: in **Move**, `Alt`+end ripples, `Alt`+cut rolls the boundary between two butted clips, and `Alt`+body slips.

- **Split (`S`)**: Splits selected clips at the playhead.
- **Ripple trim to playhead (`Q` / `W`)**: `Q` trims head to playhead and closes the gap; `W` trims tail to playhead and closes the gap.

### Keyframes

Yellow ticks along clip edges mark source keyframes (valid start points for lossless [stream copy](rendering.md)). Press `Alt`+`←` / `Alt`+`→` (or `<` / `>`) to step between keyframes; press `Q` on a keyframe to cut cleanly for stream copy.

## Speed

The **Speed** field in Properties sets clip speed in the edit (`2` = 2x faster, `0.5` = half speed). Changing speed preserves source in/out points and resizes the clip bar (rippling following clips or filling gaps).

- **Keep pitch**: Uses `atempo` instead of resampling so voice pitch stays natural (renders through the graph; press `O` to hear pitch-preserved audio).
- **Transport Preview speed** (`0.25x`-`4x`, `J`/`K`/`L`): Affects playback only, not the edit or export.
- Negative speed (reverse) and `0` (freeze) are refused by name. Sped-up clips cannot be stream-copied, and downstream `after scale` filters keep an `fx` badge in clips view (press `O`).

## A generator, laid out like a clip

**+ Generated clip...** in the timeline bar adds any linked video source filter (`testsrc`, `color`, `smptebars`, `mandelbrot`, etc.) as an ordinary clip (default 5 s; drag ends outward to extend).

- Supports move, trim, ripple, roll, slip, split, opacity, crop, and stacking.
- Arguments edit inline in Properties (e.g. `size=1920x1080:rate=25`); invalid options are refused.
- Audio generators (`sine`, `anullsrc`) are wired on the [Graph](graph.md) stage rather than placed as video clips.
- Generators never act as the master clock when a file clip is under the playhead, and scrubbing shows them running rather than at the exact frame (press `O` for exact frames).

## The When lane

Displays `enable=` time spans from [Graph](graph.md#when-it-is-on) filters directly under the video tracks (one color-coded row per node). Drag ends to resize (snapping to clips/playhead) or drag the middle to slide. Only appears when spans exist; edits undo via `Ctrl`+`Z` and save in `.fbro`.

## The Data lane

Plots decimated telemetry series parsed from GoPro `gpmd` data tracks (started from [Sources](sources.md#reading-a-data-track)) aligned against the timeline ruler.

## The sync lock

The padlock beside each track name controls ripple scope (off by default):
- **Unlocked**: Ripple affects only that track.
- **Locked**: Ripple shifts all later clips across every locked track together.

Track locks are highlighted visually, saved in `.fbro`, and undoable with `Ctrl`+`Z`. Move, trim, roll, and slip are unaffected.
