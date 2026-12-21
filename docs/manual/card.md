[← The manual](README.md)

# The card

Hardware decoding and hardware encoding are separate controls in two places because they often have opposite performance trade-offs:
- **Decode on** lives on **Sources** (a decoder belongs to an input).
- **Encoder** lives on **Encode** (an encoder belongs to an output stream).

Menus list only device types that actually succeed when probed on the current machine. Per-codec support is also checked (for example, macOS checks `VTIsHardwareDecodeSupported` so M1/M2 Macs do not offer VideoToolbox AV1 decode while M3+ Macs do). On macOS, Apple encoders appear as `H.264 (Apple)`, `H.265 (Apple)`, and `Apple ProRes (Apple)`; **Fast (GPU)** selects H.264 at 8 Mb/s because VideoToolbox has no `crf`/`cq`/`qp` mode.

**No silent fallback**: If a selected hardware device or codec is unavailable or fails to open, the render stops with the error named instead of silently falling back to CPU.

## What it measured

Built-in heuristics (such as **Pick the fastest encoder here**) were measured on an AMD Ryzen 9 7950X3D with two NVIDIA RTX 4090s:

- **Hardware decode is usually slower than CPU**: Measured 2-6x slower than multi-core software decode (8 concurrent 4K streams took 2.7 s on CPU vs. 8.2 s on GPU). Still useful for feeding hardware filter graphs without an upload step, on low-core CPUs, or to free CPU headroom.
- **AV1 decode**: 1440p60 AV1 decoded in roughly the same wall-clock time on GPU and CPU, using about one-fifth the CPU time on GPU.
- **Hardware encode is faster above SD**: Above 576 lines, GPU encode was 2-3x faster than CPU. At 360p and below, GPU transfer/setup overhead made software encode faster. Best 1080p path: software decode + hardware encode.

## Choosing it for you, on a press

**Pick the fastest encoder here** on the Encode stage applies the software-decode + hardware-encode (above 576p) rule to the current machine and reports what it changed and why. It keeps the same codec family (e.g., `libx264` to `h264_nvenc`) and never runs automatically.

## A second card

Device indices (`-hwaccel_device`) are probed by opening `0`, `1`, ... until creation fails, populating the **Which one** picker on Sources. If a `.fbro` document names a device index absent on the current machine (e.g., `-hwaccel_device 1` on a single-GPU laptop), it is shown as unavailable and refused at open rather than silently moved to device `0`.

### What the second one is worth

Two identical GPUs can differ slightly by PCIe link width, so the picker lets you target a specific card. Running two renders simultaneously across two cards only showed a meaningful gain when a single encoder was fully saturated (e.g., 4K slowest preset with hardware decode). The A/B comparison reference render intentionally runs on CPU. See [Not yet](not-yet.md) regarding concurrent renders.

## Never coming down

To keep frames entirely on the GPU (zero system-memory round trip), place `hwupload` before the output and pick a matching hardware encoder (such as `h264_nvenc`). This is all-or-nothing per file: if another video stream in the same render uses software encoding, the render is refused by name rather than silently downloading.

Caveats:
- The render ends when its graph ends (no black-frame padding past the last frame).
- Playback always downloads frames to system memory, so GPU-only paths apply to rendering, not live viewing.

## Filters on the card

`hwupload`, `hwdownload`, and any `_cuda`/`_qsv`/`_vulkan`/`_d3d11` filters compiled into `libavfilter` appear automatically in the Graph palette. The target device is derived from whichever input or filter already names one.

Sending a hardware frame to a CPU filter fails with libavfilter's pixel-format error; the Graph stage flags the node and notes which direction to transfer (`hwdownload` / `hwupload`). Clips whose input keeps frames on a device automatically get an `hwdownload` prepended to match the compositor.
