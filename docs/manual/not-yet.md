[← The manual](README.md)

# Not yet

Inventory of current limitations, how they appear in the UI, and available workarounds.

## Playback & Preview

- **Downstream resize in clips view**: Filters resizing a picture on the way in preview in both clips view and render view. Filters placed *after* a downstream `scale` cannot be placed by the clips view layout rule, so the clip shows an `fx` badge instead of rendering incorrectly. Press `O` to switch to [render view](playback.md#the-output-instead-of-the-clips).
- **Scrubbing generators**: Generators (`testsrc`, `mandelbrot`, etc.) behave like [timeline clips](timeline.md#a-generator-laid-out-like-a-clip), but FFmpeg's generator sources only run forward and cannot be seeked. Scrubbing shows the generator running rather than the exact frame at the playhead, and stepping across generators jumps clip to clip. Press `O` to see the exact frame.
- **Auto-resizing generators**: **Match the render** updates a generator's size manually, because an overlay badge like `color` is often intentionally fixed-size.
- **Graph preview falling behind**: With `O` on, [output preview](playback.md#the-output-instead-of-the-clips) keeps audio real-time by dropping video frames. A `filter_complex` graph cannot drop frames the same way (libavfilter holds every frame until consumed), so a slower-than-realtime graph gaps its audio.
- **Speed in clips view**: **Keep pitch** is only heard in output preview (`O`) and exports; clips view resamples and shifts pitch. Filters below a sped-up clip's `scale` show an `fx` badge (press `O`). At a speed change, the timeline compositor and `filter_complex` can occasionally differ by one frame due to rounding.
- **Timeline mix meter with `O` off**: With `O` on, [the meter](playback.md#the-meter-beside-the-picture) measures the render output per channel (true peak). With `O` off, it reads the system audio mix (stereo sample peak, labelled `monitor`). Press `O` before trusting levels.
- **Hardware decode in playback**: Every decoded frame is downloaded to system memory for the viewer, so `-hwaccel` on the timeline adds transfer overhead. See [The card](card.md).

## Graph & Expressions

- **Expressions animated on variables other than `t`**: Filter expressions can be graphed and edited as curves (see [what a value does over time](graph.md#what-a-value-does-over-time)) only for `t`. Other variables (`in_w`, `n`, `overlay_h`, etc.) are refused a curve by name because downstream dimensions are unknown ahead of time. Only linear segments are drawn (no easing curves), and points are edited in the graph column rather than on the viewer.
- **Two-pass filters**: `vidstabdetect`/`vidstabtransform` are not compiled into this FFmpeg build. For `loudnorm`, run `ebur128` as a measurement and apply the `loudnorm` action from the Report drawer in one render.
- **Auto re-measure cost model**: **Re-measure when stale** (off by default) re-runs measurements after edits stop (see [measuring](rendering.md#measuring-and-doing-something-about-it)), without distinguishing fast filters (`cropdetect`) from slow ones (`libvmaf`).
- **Hardware filters**: `hwupload`, `hwdownload`, and `hwupload_cuda` are present, but `scale_cuda`, `overlay_cuda`, `scale_qsv`, etc. are absent because vcpkg builds FFmpeg without the CUDA compiler. The palette reflects whatever `libavfilter` reports.

## Inputs, URLs & Capture

- **Web page URLs**: `ffmpeg-bro` opens direct media paths, protocol URLs (HLS, RTSP, HTTP media), and devices. HTML web page URLs are not resolved automatically.
- **Flaky input URLs & hanging devices**:
  - Writing supports **Keep trying** (`-f fifo`) to reconnect broken outputs (see [when the destination goes away](output.md#when-the-destination-goes-away)). Reading has no one-click reconnect; set raw `-reconnect*` protocol options on the input instead.
  - **Stop waiting** on a slow device probe stops the UI from waiting, but cannot cancel inside the OS driver; the device settles when the driver answers.
  - Opening a live session or starting a recording opens devices on the UI thread, so a camera that responds to a probe and then stalls can briefly freeze the window.
- **`pattern_type=glob`**: Disabled when `libavformat` is built without glob support.
- **Live devices on the timeline**: Devices are handled on the [Capture](capture.md) stage and cannot be placed as timeline clips because a live device cannot seek. Record first, then cut the resulting file.
- **Capture audio monitoring**: **Listen** plays to the default system output (no output-device picker) and monitors one pad at a time rather than a custom monitor mix.
- **Proper `-i` file inputs in a capture graph**: A file can be overlaid beside a device via a `movie` node (see [a file in the graph](capture.md#a-file-in-the-graph)), but full `-i` inputs (with `-probesize`, `-ss`, `-t`, `-loop`, or protocol options) are refused in capture graphs.

## Subtitles

- **Bitmap subtitles in monitor overlay**: `Subtitles` (`T`) draws text soft tracks over the monitor (see [a soft track on the monitor](subtitles.md#a-soft-track-on-the-monitor-as-the-cues-it-is)). Bitmap tracks (`dvdsub`, `hdmv_pgs_subtitle`) show a notice line in the overlay; they still render into output video via sub2video (see [drawing them, when they are pictures](subtitles.md#drawing-them-when-they-are-pictures)), visible with `O`, at the file's declared size.
- **Soft track styling in monitor overlay**: The monitor overlay draws plain text only (no font, size, position, or outline) because player rendering varies. Burn subtitles in for fixed styling (see [burning them in](subtitles.md#burning-them-in)).
- **Cue authoring in the UI**: Authoring and editing custom subtitle cues is not exposed in the UI, though the `.fbro` schema and export engine retain support for cue streams.
- **Bitmap-to-text conversion or `subtitles=` burn-in**: Converting `dvdsub`/`hdmv_pgs_subtitle` to `subrip` or burning them via `libass` is refused by name (no OCR).

## Encoding, Output & Rendering

- **Variable frame rate (`vfr`) from the timeline compositor**: `filter_complex` graphs can output `vfr` (see [frame timing](output.md#frame-timing)), but the timeline track stack and named-pad multi-stream renders refuse `vfr` because multiple sources do not share one frame clock. `passthrough` mode is not offered.
- **Interlaced content**: Field-order controls put the encoder in field mode, but the compositor works in progressive RGBA with no field-aware scaling or playback deinterlacing. Insert `yadif` on the Graph stage before compositing interlaced footage.
- **Non-standard two-pass encoders**: `-passlogfile` works for `libx264`, `libx265`, and codecs using libavcodec's standard stats file. Encoders storing pass stats elsewhere fail on pass 2 and are reported by name.
- **Hardware auto-recommendation**: **Choose for me** (see [The card](card.md#choosing-it-for-you-on-a-press)) checks which devices and encoders exist on your machine but uses heuristics tuned on one reference machine rather than running a local benchmark.
- **Simultaneous renders**: Only one render or recording job runs at a time (background fetches and live capture sessions run concurrently because they do not use the render slot).

## Data Tracks & Sound Search

- **Data tracks (`gpmd`)**: Reading and plotting GoPro `gpmd` telemetry on the Data lane works (see [reading a data track](sources.md#reading-a-data-track) and [the Data lane](timeline.md#the-data-lane)); other fourccs (`tmcd`, `fdsc`, `mebx`) are refused by name. Not yet supported: burning live readings onto video, auto-cutting on threshold crossings, >2,000-bucket decimation, or saving which series is plotted in `.fbro`.
- **Acoustic marks & workbench transcript search**:
  - Acoustic marks (`onset`, `tonal`, `voiced`) detect spectral flux, harmonicity, and voice-band energy (*when*, not *what*), without UI threshold controls for flux or frequency bands.
  - Workbench transcript search jumps to the start of the spoken segment rather than the exact word (`supercut` cuts on exact words).
