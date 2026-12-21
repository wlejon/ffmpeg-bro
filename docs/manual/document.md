[← The manual](README.md)

# The document

A `.fbro` document stores the entire pipeline state in one indented JSON file: inputs, clips, canvas, tracks, graph edits, output settings, and session view.

| Shortcut | Action |
|---|---|
| `Ctrl`+`S` | Save (`Ctrl`+`Shift`+`S` to Save As) |
| `Ctrl`+`O` | Open a `.fbro` document (replaces current edit) or add a media file |
| `Ctrl`+`N` | New document |
| `Ctrl`+`Z` | Undo (`Ctrl`+`Shift`+`Z` or `Ctrl`+`Y` to redo) |

The document name appears in the top bar with a dot when unsaved. Launch directly from the CLI with `ffmpeg-bro my-edit.fbro`. Documents are detected by content as well as extension (e.g., `cut.supercut` opens as a document).

## One window, or several

Opening a file while `ffmpeg-bro` is already running hands it to the existing window and brings it to the front (prompting if the current edit has unsaved changes).

- **Padlock icon** (beside the document name): Open by default (accepts external files). Lock it so new file launches open a separate window.
- **`--new-instance`**: Always opens a new window regardless of padlock state.

`supercut` uses the same single-instance mechanism independently; the two apps never hand files to each other.

## What is in it

| Section | Contents |
|---|---|
| **Inputs** | Each file or device in order: path, forced demuxer, demuxer/decoder options, hardware decode, trim/offset/loop |
| **Clips** | Timeline position, input id, in-point, length, [speed](timeline.md#speed), geometry, audio level. Probe metadata is re-read from the input on open. [Generator clips](timeline.md#a-generator-laid-out-like-a-clip) store filter name, parameters, and length. |
| **Canvas** | Output width/height, timeline fps, stacked vs. grid layout |
| **Tracks** | Per-track settings (currently [sync lock](timeline.md#the-sync-lock)) |
| **Graph** | User-inserted, locked, positioned, and wired nodes from the [Graph](graph.md) stage |
| **Output** | [Encode and Write](output.md) settings, plus edit-specific chapters, render range, and output path |
| **Session** | Active selection, playhead position, stage, and timeline zoom |

General encode habits (encoder, container, quality, render size) are also persisted in `localStorage` so they carry across new documents, while chapters, render range, and output path belong only to the document.

## Where you were in it

Opening a `.fbro` restores the saved selection, playhead, zoom, and active stage without adding an undo step or marking the document dirty. Documents without a saved session (or referencing a deleted clip) open at time 0, fitted, with nothing selected.

## What `Ctrl`+`N` keeps

`Ctrl`+`N` clears the timeline, inputs, graph, chapters, render range, and output path, while keeping your remembered encoder, container, quality, and render size.

## Ids, and why they are written down

Inputs and clips preserve their numeric/string ids across save and reopen so graph anchors (`clip:<id>/after-scale`), source nodes, stream-copy mappings, and saved selections always refer to the exact same file and shot.

## When a file has moved

Missing input files appear on the [Sources](sources.md) stage with libav's open error; their clips are omitted from the timeline but remain preserved in the document until the path is fixed and reopened.

## Undo

Undo stores state snapshots rather than per-operation diffs:

- **One gesture = one step**: Dragging a clip or slider records a single step on release. No-op edits record nothing.
- **Two separate histories**: Edit history (clips, inputs, canvas, graph, track locks) is separate from Encode/Write settings history. `Ctrl`+`Z` undoes only on the active side.
- **View state is excluded**: Undo never moves the playhead, selection, active stage, or zoom. Opening a document resets the undo stack.
- **Incremental reconciliation**: Undoing reuses unchanged decoders rather than rebuilding every clip.

## What it is not

- Not a media archive (no footage is copied or embedded).
- Not a full runtime snapshot (measurement analyses, render reports, and preview state are not saved).
- Not a persistent version history (undo lives only for the current session).
