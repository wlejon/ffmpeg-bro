// ffmpeg-bro-headless — the same engine, the same libav backend, driven by a
// script instead of a window.
//
// This is how the UI gets tested: load index.html, drop a real file on it,
// step the clock, screenshot the viewer, assert on the DOM. It is also useful
// on its own — a scripted media tool with the whole of ffmpeg linked in and a
// full DOM to render reports into.

#include "engine/headless_driver.h"

#include "ffmpeg_backend.h"
#include "ffmpeg_bindings.h"
#include "ffmpeg_report.h"
#include "launch_sources.h"

#include <cstdlib>
#include <filesystem>

int main(int argc, char* argv[]) {
    bro::engine::HeadlessHooks hooks;
    hooks.programName = "ffmpeg-bro-headless";
    hooks.tagline = "scripted ffmpeg-bro: bro headless with libav linked in";
    hooks.hostGrants = {"declared"};
    hooks.enabledPacks = {"soundml", "lm"};
    // The log capture first, for the reason main.cpp gives: what a script is
    // testing is often what libav had to say about it.
    hooks.beforeEngine = [] {
        ffmpegbro::installLogCapture();
        ffmpegbro::registerFfmpegBackend();
        // A file to open at start, the way `ffmpeg-bro <file>` opens one: the
        // arguments here are the script's, so the launch file comes by the
        // environment. It is what lets a suite boot the UI on a document named
        // at launch (tests/ui_open_start.js).
        if (const char* open = std::getenv("FFMPEG_BRO_OPEN"); open && *open)
            ffmpegbro::setInitialMedia({ std::filesystem::absolute(open).string() });
    };
    hooks.installHostBindings = ffmpegbro::installFfmpegBindings;
    const int rc = bro::engine::runHeadless(argc, argv, hooks);
    ffmpegbro::dropLaunchSources();
    return rc;
}
