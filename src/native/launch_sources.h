// The sources of the file a launch names, opened before the page asks for them.
#pragma once

#include "ffmpeg_input.h"

#include "video/media_source.h"

#include <memory>

namespace ffmpegbro {

/// Opens two playback sources of `in` on threads of their own: called from
/// the launch probe's thread once it has found sound or a picture to play.
void preopenLaunchSources(const MediaInput& in);

/// One of them, if `in` is the launch input and one is left that is still
/// fresh; null otherwise (the caller opens the file itself).
std::unique_ptr<bro::video::MediaSource> takeLaunchSource(const MediaInput& in);

/// Closes whatever was not taken. Called when the engine has gone.
void dropLaunchSources();

} // namespace ffmpegbro
