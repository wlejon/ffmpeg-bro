// bro.ffmpeg — the JS surface of the linked libav libraries.
#pragma once

#include <string>
#include <vector>

namespace bro::engine {
class Engine;
}

namespace ffmpegbro {

// The files named on the command line, absolute. Surfaced as
// `bro.ffmpeg.openOnStart` (the first) and `bro.ffmpeg.openAllOnStart` (all of
// them) — a binding rather than an environment variable so the UI needs
// nothing from the Node compatibility layer to find them.
void setInitialMedia(std::vector<std::string> paths);

// Probe the one media file a launch names, on a thread, for the page's first
// `probe()` of it (bindings_probe.cpp). Nothing for a document or a batch.
void startLaunchProbe(const std::vector<std::string>& paths);

// Install `bro.ffmpeg` into a realm. Wired through
// EngineConfig::installHostBindings so every realm (reloads, iframes) gets it.
void installFfmpegBindings(bro::engine::Engine& engine);

} // namespace ffmpegbro
