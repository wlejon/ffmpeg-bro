[← The manual](README.md)

# The graph

`N` (stage 4) shows the current edit as its live `-filter_complex` graph, rebuilt automatically on every timeline change.

## When there is too much of it to read

Above ~13 clips, each clip's derived chain (`-i`, `trim`, `setpts`, `scale`, `format`, and audio) folds into a single card (**Collapse** / **Expand** in the bar; **Open** expands one card). Folding affects display only; the full graph still prints and renders.

- Runs containing user-locked values stay open.
- User-inserted filters stay visible outside folds.
- The bar displays the collapsed count (`75 clips collapsed`).

## Getting around it

| Action | Gesture / Key |
|---|---|
| Box-select | Drag empty background |
| Pan | Middle-drag anywhere |
| Zoom | Mouse wheel around pointer |
| Move node(s) | Drag title bar (remembered across rebuilds until **Re-layout**) |
| Edit option | Click a value on a card, or edit in the right-hand column |
| Splice filter | Hover a wire and click `+` |
| Connect pads | Drag socket to socket (dropping on an occupied input replaces it) |
| Add connected filter | Drag a socket onto empty canvas to open a type-filtered palette |
| Cut wire / delete node | Click wire or node, then `Delete` |
| Fit / 1:1 / Re-layout | `0` (`Fit`), click percentage, **Re-layout** |
| Find node | `Ctrl`+`F` |
| Clear selection / leave | `Esc` |

Wire colors: blue = video, green = audio, orange = bitmap subtitle cues. Hollow sockets are unwired.

## Putting a filter in it

Click `+` on any wire (or **Add filter** / **Add node**) to search all ~500 linked `libavfilter` filters. Five splice points exist:

| Point | Stream state at that wire |
|---|---|
| `after decode` | Source at native resolution, pixel format, and color |
| `after scale` | Clip in RGBA at its composited size |
| `after compositing` | Whole canvas before encoder color conversion |
| `clip audio` | One clip's audio before trim/placement |
| `after mixing` | Whole audio mix |

There is no splice point after output color conversion because that step runs in the writer, not inside `libavfilter`.

## Wiring it yourself

Multi-pad filters (`overlay`, `amix`, `split`, `concat`, `xstack`) are placed and wired manually:
- Cutting a derived wire is remembered across timeline edits (**Give it back** restores it).
- Filters with dynamic pad counts (`amix=inputs=3`, `concat=n=3:v=1:a=1`) update sockets as their options change. Wires on removed pads are preserved and reported until the count increases again.

## A node that makes something out of nothing

Source filters (`color`, `testsrc`, `smptebars`, `sine`, `anullsrc`, `mandelbrot`, etc.) arrive pre-filled with the render's canvas size and fps (**Match the render** updates them if canvas size changes later). With no timeline clips, set `duration`/`d` to bound render length.

### A generator that is a clip instead

A [timeline generator clip](timeline.md#a-generator-laid-out-like-a-clip) derives its source node at the head of that clip's chain (rebuilt on timeline edits, unaffected by **Clear**). Hand-placed graph generators have no timeline bar and persist independently.

## A file the graph reads

To use an extra file (watermark, logo, audio bed) without placing it on the timeline, add an existing `-i` input from the palette's **Sources** list so all [Sources](sources.md) options (`-f`, `-probesize`, `-ss`, `-loop`, protocol options) apply. Inputs with bitmap subtitle tracks (`dvdsub`, `hdmv_pgs_subtitle`) also expose an orange **cues** socket for `overlay` (see [Drawing them, when they are pictures](subtitles.md#drawing-them-when-they-are-pictures)).

`movie` and `amovie` remain available in the palette (listed under **Opened by the graph** on Sources, with a button to promote to `-i`); Windows paths inside `movie` require escaping the drive colon (`'C\:/logo.png'`).

## An end of your own

Drag forward from any output pad to create a named output (`out2`, `out3`, ...). Named outputs become `-map [label]` pads selectable on Write (`pad:<label>`) and [Capture](capture.md). Names use letters, digits, and underscores (not `vout`/`aout`, no duplicates, not wired directly from `-i` without an intermediate filter such as `null`). Once a custom output is wired, `video out` may be left empty.

## When it will not run

Invalid graphs display errors directly on the offending node, in the right column, and on the Graph spine card (`will not run`):
- Unwired required input pad
- Output pad read by more than one input (insert `split`)
- Unread output pad
- Video/audio pad type mismatch
- Cycle (feedback loop)
- Unknown filter name in this build
- Nothing wired to any output

Invalid graphs are not silently approximated: Write falls back to the internal compositor without custom filters and warns on Encode.

## Seeing what each node produces

Video nodes render live looping previews through `libavfilter` (drag a card's corner to resize; remembered per node). Previews render one at a time behind active exports, only for visible cards, only after edits settle, and only for the upstream subgraph of each node. **At playhead** refreshes; **Previews** toggles previews off.

## Playing a node

Click `▶` on a node card to play that node forward through the render range (one node at a time, rendering ahead into cached segments with sustained rate readout such as `0.42x` when slower than realtime). Click **Measure to here** in the right column to run measurement filters up to that node only (see [Measuring](rendering.md#measuring-and-doing-something-about-it)).

## When it is on

For filters supporting `AVFILTER_FLAG_SUPPORT_TIMELINE`, the **When** strip edits `enable=` time spans (`between`, `from`/`gt`/`gte`, `until`/`lt`/`lte`), showing the playhead (`⇤`/`⇥` snap ends to playhead; **On from here** adds an open span). Complex expressions (`mod(t,4)`, `n`, `pos`) are preserved verbatim without approximation. Filters without timeline support disable the strip and flag invalid `enable=` expressions before render.

### And the span is on the timeline, where the shot is

Every timeline-clock `enable=` span also appears on the timeline's [When lane](timeline.md#the-when-lane) (one color-coded row per node), synchronized with `Ctrl`+`Z` undo.

## What a value does over time

String-typed filter options that `libavutil` parses as expressions offer **Vary over time** (`Value over time` curve evaluated directly by `av_expr_parse`/`av_expr_eval`).

- **Points**: Adds linear segments over `t` (`⇤` snaps to playhead; **Another point** adds; **Hold it still** resets to a constant). Hand-edited expressions outside the point format still plot via `libavutil` without being overwritten.
- **`eval` option**: For filters carrying `eval` (`scale`, `overlay`, `pad`, `volume`, `eq`, etc.), the panel warns and offers a one-click fix if `eval` is not set to per-frame.
- **Curve limits**: Only `t` is supplied to the curve plotter. Expressions using `in_w`, `main_h`, `n`, or filters where `t` means thickness (`drawbox`, `drawgrid`) are refused a curve by name while still passing verbatim to the render.

## Locks

Editing any value on a derived node locks that node so timeline changes preserve your override while regenerating everything around it. Locked controls dim with a dot in Properties (**Unlock** restores derivation). Splitting a clip copies filters and locks to both halves (not manual wires).

Graph overrides persist in `localStorage` (workspace) and `.fbro` documents (edit); all graph actions undo with `Ctrl`+`Z`.

## What changes when there is one

Adding any user filter switches rendering automatically from the internal RGBA compositor to `libavfilter`, and the bottom command bar switches from **Equivalent** to **Run, not translated**.

## A filter in the viewer

Clips with single-chain filters preview live on the program monitor via `/@fx/` views (respecting pixel-format conversions, `enable=` clocks, and input-side resizes). Clips keep an `fx` badge instead of previewing inaccurately when they have:
- A resize below the clip's `scale` point
- A forked or multi-input graph

Press `O` to preview those through [the live render output](playback.md#the-output-instead-of-the-clips).
