// **The file a launch names is opened for playback before the page asks.**
// Opened with one file, this is somebody's media player, and the page's
// <video> opens two sources of it (the picture's pipeline and its sound), each
// ~33 ms of reading the container's index on a long .mov, the pipeline's on
// the main thread, once the page's script runs: after the window, the GPU and
// the globals, ~250 ms into the launch. The launch probe (bindings_probe.cpp)
// has read the file by ~70 ms; once it has found something to play, both
// sources open on threads, and the backend's first two opens of that same
// plain input take them instead of opening the file again.
//
// Each is handed out once and only while fresh: a later open of the file reads
// it again, as it should, since files change. What is not taken (an input the
// page opened with options of its own, a file it refused) is closed at the
// first open that does not match, or when the engine has gone.
#include "launch_sources.h"

#include "backend_internal.h"

#include <chrono>
#include <future>
#include <mutex>
#include <utility>
#include <vector>

namespace ffmpegbro {

namespace {

using Clock = std::chrono::steady_clock;
using Source = std::unique_ptr<bro::video::MediaSource>;

// Far past a launch's first <video> (~0.3 s warm, ~0.9 s on the first launch
// after an update), short of anything a person does next: a source handed out
// later than this would be a reading of the file from some time ago.
constexpr auto kFresh = std::chrono::seconds(5);

std::mutex g_mutex;
MediaInput g_input;
Clock::time_point g_openedAt;
std::vector<std::future<Source>> g_sources;

} // namespace

void preopenLaunchSources(const MediaInput& in) {
    std::vector<std::future<Source>> old;
    {
        std::lock_guard<std::mutex> g(g_mutex);
        old = std::move(g_sources);
        g_sources.clear();
        g_input = in;
        g_openedAt = Clock::now();
        for (int i = 0; i < 2; ++i)
            g_sources.push_back(std::async(std::launch::async,
                                           [in] { return backend_detail::openPlainSource(in); }));
    }
}

Source takeLaunchSource(const MediaInput& in) {
    std::future<Source> taken;
    std::vector<std::future<Source>> stale;
    {
        std::lock_guard<std::mutex> g(g_mutex);
        if (g_sources.empty()) return nullptr;
        if (!(in == g_input) || Clock::now() - g_openedAt > kFresh) {
            // Closed outside the lock: an open still running is waited for.
            stale = std::move(g_sources);
            g_sources.clear();
            return nullptr;
        }
        taken = std::move(g_sources.back());
        g_sources.pop_back();
    }
    // Null if the open failed: the caller opens the file itself, and says why.
    return taken.get();
}

void dropLaunchSources() {
    std::vector<std::future<Source>> old;
    {
        std::lock_guard<std::mutex> g(g_mutex);
        old = std::move(g_sources);
        g_sources.clear();
    }
}

} // namespace ffmpegbro
