[← The manual](README.md)

# The picture

The viewer is an output canvas with its own size (`Match clip`, 1080p, vertical, 4K, or custom dimensions), and each clip is placed inside it. A portrait phone clip and a 16:9 clip can share a timeline with the exact black bars the export produces.

Every clip under the playhead renders at once, bottom track first, so V2 composites over V1. Per-clip controls in the **Properties** panel:

| Property | Behavior |
|---|---|
| **Track** | Lane position in the vertical stack |
| **Opacity** | Transparency over tracks below |
| **Audio** | Per-clip gain and mute, multiplied by the transport volume |
| **Fade** | Fade-in and fade-out duration in seconds (picture and sound together; fade to black over empty canvas, dissolve over a lower track). Drawn as corner ramps on the timeline; splitting preserves each end's fade. |
| **Fit / Fill / Stretch / 1:1** | How the clip fits the canvas |
| **Scale** | Slider, or mouse wheel over the viewer |
| **Position** | Drag the picture directly |
| **Crop** | Four edge values, or press `C` for handles on the viewer. Cropping trims edges in place without re-fitting. |

With crop handles active (`C`):
- Drag edges to crop.
- Drag **inside** the box to move the cropped piece across the frame.
- `Alt`+drag inside the box to slide the picture underneath while keeping the crop box fixed.

With multiple clips selected, the Properties panel edits all of them. Disagreeing fields display blank or `mixed` so tabbing past a field never overwrites the rest.

## Grid

`Grid` (`G`) ignores per-clip placement and assigns each clip an equal cell matching the canvas aspect ratio (4 clips = 2x2, 12 clips = 4x3, 3 clips = 2x2 with an empty cell). Scale and position still work inside each cell.

All clips play in sync automatically; brief drift on heavy multi-stream 1080p60 footage corrects within a few frames.
