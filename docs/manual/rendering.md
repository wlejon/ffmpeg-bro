[← The manual](README.md)

# Rendering

Covers stream copy, the live command bar, render reports, measurement plots, and A/B encode previews on the Write and Encode stages.

## Copying instead of encoding

Stream copy moves packets directly from demuxer to muxer without decoding:

| Task | How |
|---|---|
| **Rewrap** | Click **Rewrap `<file>`** under the stream list, then pick the target container |
| **Lossless cut** | Click **Cut `<file>`** (copies each stream over the timeline trim span) |
| **Replace audio** | Copy the video row and encode/mix the audio row |
| **Extract** | Remove unwanted stream rows |
| **Carry data track** | Click `+ Data` (named by fourcc, e.g. `gpmd`, `tmcd`, `mebx`; supported in MP4/MOV/MPEG-TS, refused in Matroska; see [Reading a data track](sources.md#reading-a-data-track)) |

**Keyframe rule**: Copied streams can only start at a keyframe. Opening a copied row displays keyframes along the input clock, reports the exact lead-in offset if `From` is not on a keyframe, and offers **Snap** and **Follow the clip** (which tracks subsequent timeline trims and moves the clip head when snapped; clips with [speed](timeline.md#speed) changes are refused). Keyframe scans time out after 500 ms on unindexed/remote streams and report how far they reached.

**Conflicts are reported explicitly**: Multiple clips, graph filters, crop/opacity/fade, resizing, incompatible container/codec pairs, or encoder options on a copied row are flagged or refused by name.

**Per-stream metadata & bitstream filters** (inside each open stream row):
- **Language** (ISO 639-2), **Name**, **Flags** (all `libavformat` dispositions), **Tag** (fourccs accepted by the chosen muxer, e.g., `hvc1` vs. `hev1`), and arbitrary **Metadata** key/value pairs.
- **Bitstream filters** (`-bsf`): Ordered chain narrowed to filters valid for the stream's codec (`h264_mp4toannexb`, `hevc_metadata`, `dump_extra`, `setts`, etc.).
- **Attachments vs. chapters**: Attachments are stream rows (`-attach`); chapters appear in a separate table.

## The command

The bottom bar displays the live `ffmpeg` command for the current edit (expandable to one filter chain per line, with **Copy**).

- **Exact**: All input, encoder, muxer, metadata, and stream-mapping flags.
- **Equivalent** (dimmed): The filtergraph when no custom graph nodes are present and rendering uses the internal compositor. Switches to **Run, not translated** once custom graph nodes are added.
- Unexpressible edits show no graph and state why. Chapters are noted separately because CLI `ffmpeg` reads them from a metadata input rather than a flag.

## What the render said

The bottom Report bar summarizes the last render (`R` toggles the drawer) and persists until **Clear** is clicked:
- **Messages**: `av_log` lines attributed by `AVClass` source, filtered to warnings/errors by default (**Everything** includes info). Damaged playback stretches are grouped as amber notices; during rendering they remain errors.
- **Measured**: Frame metadata series from analysis filters (`cropdetect`, `blackdetect`, `silencedetect`, `ebur128`, `signalstats`, `astats`, `psnr`, `ssim`, `libvmaf`, etc.).

## Measuring, and doing something about it

Shortcuts in the Report drawer (`Crop`, `Black`, `Scenes`, `Freezes`, `Levels`, `Silence`, `Loudness`, `Sound levels`) place the corresponding filter on the Graph stage with required options pre-set (e.g., `metadata=1` on `ebur128`).

- **Measure now**: Runs the full graph to `-f null -` at full resolution (no file written).
- **Measure to here** (on a node panel): Runs only the upstream subgraph feeding that node.
- **Plots**: Click any series to plot up to six lines over the render range with a crosshair; clicking jumps the playhead.
- **Actions**:
  - `cropdetect`: Adds a `crop` node right after the detector (refused if crop bounds had not settled or already fill the frame).
  - `ebur128`: Applies measured parameters to `loudnorm` (requires reaching end of input).
  - `blackdetect`, `silencedetect`, `freezedetect`, `scdet`: Places cut points on the timeline.
- **Staleness**: Edits mark prior findings stale (`measured before the last edit`) and disable apply buttons while keeping raw plots visible. **Re-measure when stale** (off by default) re-runs once edits pause, without preempting active renders.

## What the settings cost, as a number

The Encode stage A/B comparison renders the chosen range both at your settings and losslessly, reporting aggregate `PSNR`, `SSIM`, and (if linked) `libvmaf` across all frames.

## Preview

**Render preview** encodes 1-10 s from the current playhead both at your settings and losslessly, presenting a synchronized split-screen wipe (`Space` play/pause, `←`/`→` step frame) with measured bitrate, extrapolated full-file size, and encode speed.

Changing quality re-renders only the candidate; changing size or timeline edits invalidates both. Both temporary files live in `tempPath` (lossless references take ~15 MB/s at 720p).

Exports run on a worker thread with frame count, fps, ETA, and clean **Stop** (closing the container so partial output stays playable). Color matrices convert explicitly and output streams are tagged to match; display-matrix rotation is baked upright.
