cmake_minimum_required(VERSION 3.24)

# vcpkg supplies ffmpeg (and, transitively, what bro's own services need), from
# the manifest in `vcpkg.json` beside this file — that is the one home for what
# this build links, and the toolchain installs it during the configure below.
# Set before project() so the toolchain file is picked up.
#
# When -Dbro_DIR=<bro build> is passed on Linux/macOS (without
# -DFFMPEG_BRO_STATIC_ENGINE=ON) and system FFmpeg is available via pkg-config
# (or CMAKE_PREFIX_PATH is set), skip activating vcpkg so we do not trigger a
# redundant FFmpeg port build.
set(_fbro_prebuilt_bro_req OFF)
if(NOT CMAKE_HOST_SYSTEM_NAME STREQUAL "Windows"
   AND DEFINED bro_DIR
   AND NOT FFMPEG_BRO_STATIC_ENGINE)
    set(_fbro_prebuilt_bro_req ON)
endif()

if(CMAKE_SOURCE_DIR STREQUAL CMAKE_CURRENT_SOURCE_DIR AND NOT DEFINED CMAKE_TOOLCHAIN_FILE)
    set(_fbro_use_vcpkg TRUE)
    if(_fbro_prebuilt_bro_req)
        if(CMAKE_PREFIX_PATH OR DEFINED ENV{CMAKE_PREFIX_PATH})
            set(_fbro_use_vcpkg FALSE)
        else()
            find_program(_fbro_pkg_config pkg-config)
            if(_fbro_pkg_config)
                execute_process(
                    COMMAND "${_fbro_pkg_config}" --exists
                            libavdevice libavfilter libswscale libavformat libavcodec libswresample libavutil
                    RESULT_VARIABLE _fbro_pc_rc
                    OUTPUT_QUIET ERROR_QUIET)
                if(_fbro_pc_rc EQUAL 0)
                    set(_fbro_use_vcpkg FALSE)
                endif()
            endif()
        endif()
    endif()
    if(_fbro_use_vcpkg AND DEFINED ENV{VCPKG_ROOT})
        set(CMAKE_TOOLCHAIN_FILE "$ENV{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake"
            CACHE STRING "vcpkg toolchain")
    endif()
endif()

# ── and say so here if it does not ────────────────────────────────────────
#
# Nothing above is required to succeed, so without a toolchain the configure
# carries happily on and dies two hundred lines later inside vcpkg's own
# `GameNetworkingSocketsConfig.cmake`, whose `find_dependency(Protobuf)` is
# unqualified and therefore searches the system. What a contributor is then
# told, verbatim, is `Could NOT find Protobuf` — a package this repository does
# not use, does not name anywhere, and cannot install. The one thing actually
# missing, vcpkg, appears nowhere in the message. This cost a session here on a
# machine where `VCPKG_ROOT` was simply never set, and both the README and
# AGENTS.md document `cmake -B build` as if it were unconditional.
#
# So refuse, with the sentence bro's own absence gets twenty lines down. The
# guard is deliberately the widest thing that is still true: any of a toolchain,
# `VCPKG_ROOT`, or a prefix path means *something* has told CMake where the
# dependencies are, and that is not this file's business to second-guess — a
# system-libav build passing `-DCMAKE_PREFIX_PATH=...` is a legitimate way to
# build this and must not be blocked by a check about vcpkg. When linking a
# prebuilt bro on Linux/macOS (-Dbro_DIR=...), FFmpeg discovery runs after
# project() and reports cleanly if missing.
if(NOT _fbro_prebuilt_bro_req
   AND NOT DEFINED CMAKE_TOOLCHAIN_FILE
   AND NOT DEFINED ENV{VCPKG_ROOT}
   AND NOT CMAKE_PREFIX_PATH
   AND NOT DEFINED ENV{CMAKE_PREFIX_PATH})
    message(FATAL_ERROR
        "No vcpkg toolchain, and nothing else saying where the dependencies are.\n"
        "ffmpeg and bro's services come from vcpkg here. Either set VCPKG_ROOT, or pass\n"
        "  -DCMAKE_TOOLCHAIN_FILE=<vcpkg>/scripts/buildsystems/vcpkg.cmake\n"
        "vcpkg.json beside this file lists what gets installed, and the toolchain is\n"
        "what reads it — without one, nothing does.\n"
        "If the dependencies are genuinely somewhere else, pass -DCMAKE_PREFIX_PATH=<dir>\n"
        "and this check will stand aside.")
endif()

project(ffmpeg-bro VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Where bro lives. A bro_dependency (cmake/bro_deps.cmake): the ../bro working
# tree beside this repo, like bro's own multi-repo layout, else the head of
# bro's main (a release tag: the commit cmake/bro_lock.cmake locks), fetched at
# configure; -DFETCHCONTENT_SOURCE_DIR_BRO=<path> picks another tree. bro
# declares every library it builds itself, so this repo declares only bro.
include(${CMAKE_CURRENT_SOURCE_DIR}/cmake/bro_deps.cmake)

# bro provides modular capability packs (`BRO_PACKS`). ffmpeg-bro only needs
# `soundml` (`bro.sense`, `brosoundml::SensorHub`, Whisper, Parakeet) and `lm`
# (`brolm::whisper::Tokenizer`, `brolm::t5::Tokenizer`), omitting unused packs
# (`flora`, `diffusion`, `vision`, `net`, `remote`, `wl`, `lua`).
#
# On Linux and macOS, passing -Dbro_DIR=<bro build tree> links that tree's
# libbro + libbro_ext_lm + libbro_ext_soundml directly (hundreds of times faster
# than compiling bro as a subproject); -DFFMPEG_BRO_STATIC_ENGINE=ON forces the
# static subproject build everywhere.
option(FFMPEG_BRO_STATIC_ENGINE "Link bro's static libraries instead of libbro" OFF)
if(NOT WIN32 AND bro_DIR AND NOT FFMPEG_BRO_STATIC_ENGINE)
    find_package(bro CONFIG REQUIRED)
    message(STATUS "ffmpeg-bro: linking libbro of the bro build at ${BRO_BINARY_DIR}")
    set(BRO_DIR "${BRO_SOURCE_DIR}")
    set(BRONZE_DIR "${BRO_BRONZE_SOURCE_DIR}")
    set(FFMPEG_BRO_ENGINE bro::libbro)
    set(FFMPEG_BRO_PREBUILT_BRO ON)
    if(BRO_VCPKG_INSTALLED_DIR AND EXISTS "${BRO_VCPKG_INSTALLED_DIR}")
        list(APPEND CMAKE_PREFIX_PATH "${BRO_VCPKG_INSTALLED_DIR}")
    endif()
else()
    bro_dependency(bro GITHUB wlejon/bro TARGET bro_engine
                   OPTIONS BRO_PACKS=soundml\;lm BRO_SHARED_PACKS=OFF)
    set(BRO_DIR "${bro_SOURCE_DIR}")
    set(FFMPEG_BRO_ENGINE ${BRO_BRASS_LIB} bro_engine bro_bronze_host bro_bronze_js)
    set(FFMPEG_BRO_PREBUILT_BRO OFF)
endif()

# ── ffmpeg ────────────────────────────────────────────────────────────────
#
# Linking these is what makes this binary GPL, and the reason this
# application lives outside bro's MIT tree.
find_package(FFMPEG QUIET)
if(NOT FFMPEG_FOUND AND NOT WIN32)
    find_package(PkgConfig QUIET)
    if(PKG_CONFIG_FOUND)
        pkg_check_modules(FFMPEG QUIET
            libavdevice libavfilter libswscale libavformat libavcodec libswresample libavutil)
    endif()
endif()
if(NOT FFMPEG_FOUND)
    message(FATAL_ERROR
        "Could not find FFmpeg (libavdevice, libavfilter, libswscale, libavformat, libavcodec, libswresample, libavutil).\n"
        "Install FFmpeg development packages (pkg-config on Linux/macOS) or configure with vcpkg:\n"
        "  -DCMAKE_TOOLCHAIN_FILE=<vcpkg>/scripts/buildsystems/vcpkg.cmake")
endif()

# FFmpeg 7.1 or newer: the encoders' formats, rates and layouts are asked with
# `avcodec_get_supported_config` (libavcodec 61.13), and an older FFmpeg failed
# minutes into the build on that one call. Said here instead, with the version
# found, by reading libavcodec's own version headers.
set(_avc_major "")
set(_avc_minor "")
foreach(_dir ${FFMPEG_INCLUDE_DIRS} ${FFMPEG_INCLUDEDIR})
    foreach(_h version_major.h version.h)
        if(EXISTS "${_dir}/libavcodec/${_h}")
            file(STRINGS "${_dir}/libavcodec/${_h}" _lines
                 REGEX "^#define LIBAVCODEC_VERSION_(MAJOR|MINOR) +[0-9]+")
            foreach(_l ${_lines})
                if(_l MATCHES "MAJOR +([0-9]+)")
                    set(_avc_major ${CMAKE_MATCH_1})
                elseif(_l MATCHES "MINOR +([0-9]+)")
                    set(_avc_minor ${CMAKE_MATCH_1})
                endif()
            endforeach()
        endif()
    endforeach()
    if(_avc_major AND NOT _avc_minor STREQUAL "")
        break()
    endif()
endforeach()
if(_avc_major AND NOT _avc_minor STREQUAL "")
    if("${_avc_major}.${_avc_minor}" VERSION_LESS "61.13")
        message(FATAL_ERROR
            "FFmpeg is too old: libavcodec ${_avc_major}.${_avc_minor} was found, and this "
            "application needs FFmpeg 7.1 or newer (libavcodec 61.13+, for "
            "avcodec_get_supported_config).\n"
            "Install a newer FFmpeg (Homebrew's ffmpeg, a distribution backport, or vcpkg).")
    endif()
    message(STATUS "FFmpeg: libavcodec ${_avc_major}.${_avc_minor}")
else()
    message(STATUS "FFmpeg: libavcodec's version headers were not found; not checking the version")
endif()

# The backend + its JS surface, as a library so the app and its tests share
# one build of it. The encode half is several files rather than one: each stage of the render —
# what the sources are, how a frame is composited, what the file is written
# with — changes for different reasons, and two-pass, stream copy and the
# hardware paths each need one of them to change without touching the others.
# The `bindings_*` half is split along the same seam for the same reason: one
# file per part of ffmpeg's own model, each owning the calls, the helpers that
# build their answers and the prose saying why they are shaped that way. See
# src/native/bindings_install.h.
add_library(ffmpeg-bro-core STATIC
    src/native/ffmpeg_backend.cpp
    src/native/ffmpeg_backend_decoders.cpp
    src/native/launch_sources.cpp
    src/native/ffmpeg_bindings.cpp
    src/native/bindings_value.cpp
    # Subsystem bindings
    src/native/bindings_spec.cpp
    src/native/bindings_probe.cpp
    src/native/bindings_render.cpp
    src/native/bindings_capture.cpp
    src/native/bindings_capabilities.cpp
    src/native/bindings_expr.cpp
    src/native/bindings_fetch.cpp
    src/native/bindings_proxy.cpp
    src/native/bindings_data.cpp
    src/native/bindings_marks.cpp
    src/native/bindings_playback.cpp
    src/native/bindings_sequence.cpp
    src/native/ffmpeg_capabilities.cpp
    src/native/ffmpeg_capabilities_formats.cpp
    src/native/ffmpeg_data.cpp
    src/native/data_gpmf.cpp
    src/native/ffmpeg_capture.cpp
    src/native/ffmpeg_capture_session.cpp
    src/native/capture_graph.cpp
    src/native/ffmpeg_export.cpp
    src/native/ffmpeg_export_pass.cpp
    src/native/ffmpeg_hardware.cpp
    src/native/ffmpeg_input.cpp
    src/native/ffmpeg_job.cpp
    src/native/ffmpeg_report.cpp
    src/native/playback_filter.cpp
    src/native/playback_output.cpp
    src/native/probe_async.cpp
    src/native/sound_marks.cpp
    src/native/transcribe.cpp
    src/native/bindings_transcribe.cpp
    src/native/spoken_words.cpp
    src/native/bindings_words.cpp
    src/native/sound_meter.cpp
    src/native/ffmpeg_sequence.cpp
    src/native/export_compositor.cpp
    src/native/export_copy.cpp
    src/native/export_frame.cpp
    src/native/export_graph.cpp
    src/native/export_source.cpp
    src/native/export_sub2video.cpp
    src/native/export_subtitle.cpp
    src/native/export_timeline.cpp
    src/native/export_writer.cpp
    src/native/export_writer_streams.cpp
    src/native/export_writer_io.cpp
    src/native/fetch_queue.cpp
    src/native/proxy_queue.cpp
)

# BRONZE_DIR: the bronze tree bro chose (bro reports it in the cache).
target_include_directories(ffmpeg-bro-core
    PUBLIC  "${CMAKE_CURRENT_SOURCE_DIR}/src/native"
            "${BRONZE_DIR}/src"
    PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS}
)
target_link_libraries(ffmpeg-bro-core PRIVATE bro_video bronze::runtime_shared ${FFMPEG_LIBRARIES})
if(APPLE)
    # `VTIsHardwareDecodeSupported`: whether this Mac's media engine decodes a
    # codec, which libavcodec's tables cannot say (ffmpeg_hardware.cpp).
    target_link_libraries(ffmpeg-bro-core PRIVATE "-framework VideoToolbox")
endif()
target_link_directories(ffmpeg-bro-core PRIVATE ${FFMPEG_LIBRARY_DIRS})

# ── bro's acoustic sensors, linked rather than called through JS ───────────
#
# `src/native/sound_marks.cpp` drives `brosoundml::SensorHub` directly — the same
# class, the same configuration and the same framing loop `bro.sense.analyze()`
# runs — because that call is synchronous on the UI thread and was measured at
# ~58x realtime, which is a 5.4-second frozen window for a five-minute clip and
# about thirty-one seconds for half an hour. The reasoning in full, including why
# chunking `analyze` is not the fix, is at the top of src/native/sound_marks.h.
#
# `brosoundml` is a target in this build tree already: bro's
# `third_party/CMakeLists.txt` adds it, from a `../brosoundml` working tree
# where there is one and from its main otherwise. `brotensor` comes with it,
# PUBLIC, because the mel front-end is composed of its ops. So this adds no
# source, no download and no port — only a link line and a name on the include
# path.
#
# **Unconditional.** There is no build of this library without brosoundml in it,
# so there is no `if` here and no compile definition either. PUBLIC because
# ffmpeg-bro-core is a static library and its consumers need brosoundml's
# archive at link time.
#
# The target check stays as a guard: bro always adds the target from a
# `../brosoundml` working tree or from its main, so its absence means bro's
# third-party wiring changed under this file.
if(NOT TARGET brosoundml::brosoundml)
    message(FATAL_ERROR
        "No brosoundml target was created. bro adds it from a ../brosoundml "
        "working tree or from GitHub; check bro's third_party/CMakeLists.txt.")
endif()
target_link_libraries(ffmpeg-bro-core PUBLIC brosoundml::brosoundml)

# ── brolm, for the one thing brosoundml deliberately does not do ───────────
#
# `src/native/transcribe.cpp` drives `brosoundml::Whisper`, which is
# tokenizer-free by design: it takes an already-tokenized prompt and emits token
# ids, and exactly two ints cross that boundary. Somebody has to be the
# tokenizer, and `brolm::whisper::Tokenizer` is the one brosoundml is written
# against — `build_prompt` for the decode prefix and `decode` for the words.
#
# Reimplementing it here was the alternative and is not a real one: it is a
# byte-level BPE plus ~1600 special tokens read out of the checkpoint's own
# vocab.json, and a second implementation that disagreed about a single merge
# would silently transcribe different words.
#
# `src/native/spoken_words.cpp` needs the same thing one model along, and more
# sharply. `brosoundml::Parakeet` also emits ids, and where a word *begins* is
# visible only to the tokenizer: SentencePiece's boundary marker survives the
# detokenization of a run and not of a single id, so `brolm::t5::Tokenizer` is
# what turns ids into words at all. A word-timed transcript is the whole point of
# that file — spoken_words.h says why — and there is no version of it that does
# not go through this library.
#
# Costs nothing to add: `brolm` is already built by bro, so the target exists
# and is already compiled. This is a link line and a name on the include path,
# exactly as brosoundml above.
if(NOT TARGET brolm::brolm)
    message(FATAL_ERROR
        "No brolm target was created. brosoundml's Whisper is tokenizer-free "
        "and src/native/transcribe.cpp needs brolm::whisper::Tokenizer to build "
        "a prompt and decode the ids back into words.")
endif()
target_link_libraries(ffmpeg-bro-core PUBLIC brolm::brolm)

add_executable(ffmpeg-bro WIN32 src/native/main.cpp)
target_link_libraries(ffmpeg-bro PRIVATE ffmpeg-bro-core ${FFMPEG_BRO_ENGINE})
target_include_directories(ffmpeg-bro PRIVATE "${BRO_DIR}/src")
if(NOT FFMPEG_BRO_PREBUILT_BRO)
    bro_bronze_stage_runtime(ffmpeg-bro)
endif()

# The second application, over the same core and the same UI *model*: finding
# what was said in a long recording and cutting it together. A separate
# executable rather than a mode, for the reason its own main.cpp gives.
#
# Named `supercut` and not `ffmpeg-bro-supercut`. The prefix was there because
# every target in this file has it, which is a reason about the build tree and
# not about the thing being built: this ships in the same download as
# `ffmpeg-bro`, opens its own window under its own name, and is a tool somebody
# types the name of. `ffmpeg-bro-supercut` reads as a variant of the workbench,
# which is exactly what supercut_main.cpp says it is not.
add_executable(supercut WIN32 src/native/supercut_main.cpp)
target_link_libraries(supercut PRIVATE ffmpeg-bro-core ${FFMPEG_BRO_ENGINE})
target_include_directories(supercut PRIVATE "${BRO_DIR}/src")
if(NOT FFMPEG_BRO_PREBUILT_BRO)
    bro_bronze_stage_runtime(supercut)
endif()

# The same engine and the same backend, driven by a script. This is what the
# UI tests run against, and a usable scripted media tool in its own right.
add_executable(ffmpeg-bro-headless src/native/headless_main.cpp)
target_link_libraries(ffmpeg-bro-headless PRIVATE ffmpeg-bro-core ${FFMPEG_BRO_ENGINE})
target_include_directories(ffmpeg-bro-headless PRIVATE "${BRO_DIR}/src")
if(NOT FFMPEG_BRO_PREBUILT_BRO)
    bro_bronze_stage_runtime(ffmpeg-bro-headless)
endif()

if(MSVC)
    # Same reason bro.exe needs it: Bronze's interpreter/JIT frames can grow deep
    # under JS recursion and overflow the default 1 MB Windows stack.
    target_link_options(ffmpeg-bro PRIVATE /STACK:8388608 /ENTRY:mainCRTStartup)
    target_link_options(supercut PRIVATE /STACK:8388608 /ENTRY:mainCRTStartup)
    target_link_options(ffmpeg-bro-headless PRIVATE /STACK:8388608)
endif()
if(WIN32)
    target_sources(ffmpeg-bro PRIVATE src/native/ffmpeg-bro.rc)
    target_link_libraries(ffmpeg-bro PRIVATE ws2_32)
    target_link_libraries(supercut PRIVATE ws2_32)
    target_link_libraries(ffmpeg-bro-headless PRIVATE ws2_32)
endif()

# Single-config generators (Ninja, Makefiles) default to putting executables
# directly in ${CMAKE_BINARY_DIR} (build/), whereas multi-config generators
# (Visual Studio) put them in build/<Config>/. Putting the three host
# executables in build/<Config>/ everywhere matches locateApp()
# (build/Release/../../<app>), the paths in AGENTS.md, and keeps
# util::engineDir() (build/Release) separate from build/corpus, build/cuts, and
# build/fixtures (which bro's AppPermissions would otherwise block as lying
# inside util::engineDir()).
if(NOT CMAKE_CONFIGURATION_TYPES)
    set(_fbro_cfg "${CMAKE_BUILD_TYPE}")
    if(NOT _fbro_cfg)
        set(_fbro_cfg "Release")
    endif()
    set(_fbro_exe_dir "${CMAKE_BINARY_DIR}/${_fbro_cfg}")
    foreach(_t ffmpeg-bro supercut ffmpeg-bro-headless)
        set_target_properties(${_t} PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${_fbro_exe_dir}")
    endforeach()
    if(NOT FFMPEG_BRO_PREBUILT_BRO)
        set(_fbro_stage_stamp "${CMAKE_BINARY_DIR}/fbro_bronze_staged_${_fbro_cfg}.stamp")
        if(WIN32)
            add_custom_command(
                OUTPUT "${_fbro_stage_stamp}"
                COMMAND ${CMAKE_COMMAND} -E make_directory "${_fbro_exe_dir}"
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                        $<TARGET_FILE:bronze_runtime_shared> "${_fbro_exe_dir}"
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                        $<TARGET_LINKER_FILE:bronze_runtime_shared> "${_fbro_exe_dir}"
                COMMAND ${CMAKE_COMMAND} -E touch "${_fbro_stage_stamp}"
                DEPENDS bro_bronze_runtime_staged bronze_runtime_shared
                VERBATIM)
        else()
            add_custom_command(
                OUTPUT "${_fbro_stage_stamp}"
                COMMAND ${CMAKE_COMMAND} -E make_directory "${_fbro_exe_dir}"
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                        $<TARGET_FILE:bronze_runtime_shared> "${_fbro_exe_dir}"
                COMMAND ${CMAKE_COMMAND} -E touch "${_fbro_stage_stamp}"
                DEPENDS bro_bronze_runtime_staged bronze_runtime_shared
                VERBATIM)
        endif()
        add_custom_target(fbro_bronze_runtime_staged DEPENDS "${_fbro_stage_stamp}")
        foreach(_t ffmpeg-bro supercut ffmpeg-bro-headless)
            add_dependencies(${_t} fbro_bronze_runtime_staged)
        endforeach()
    endif()
endif()

# ── tests ─────────────────────────────────────────────────────────────────
#
# Decodes a real file through bro's registry, so it exercises exactly the path
# <video> takes: backend precedence, demux, reordering, seek, audio.
add_executable(ffmpeg-bro-decodetest tests/decode_test.cpp)
target_link_libraries(ffmpeg-bro-decodetest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-decodetest PRIVATE "${BRO_DIR}/src")

# Renders a timeline and opens the result: canvas geometry, opacity, the audio
# mix, cancellation, and that what came out is a file this app can read back.
add_executable(ffmpeg-bro-exporttest tests/export_test.cpp)
target_link_libraries(ffmpeg-bro-exporttest PRIVATE ffmpeg-bro-core bro_video)
# libav's headers as well as bro's: a multi-stream file is checked by opening it
# with libavformat and reading the dispositions and codec tags off the streams,
# which probeMedia() deliberately does not report.
target_include_directories(ffmpeg-bro-exporttest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# What this build can write, read, reach and capture: the registry walks
# behind the muxer picker, the option tables behind the columns, and a render
# into a muxer chosen by name rather than by filename.
add_executable(ffmpeg-bro-captest tests/capability_test.cpp)
target_link_libraries(ffmpeg-bro-captest PRIVATE ffmpeg-bro-core bro_video)
# libav's headers as well: what a muxer wrote is checked by opening the result
# and asking libavformat what it thinks the file is.
target_include_directories(ffmpeg-bro-captest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# An input is an `-i`: a forced demuxer, an option bag whose unknown keys are
# errors, a window that moves the input's own clock, and the token playback
# opens one by.
add_executable(ffmpeg-bro-inputtest tests/input_test.cpp)
target_link_libraries(ffmpeg-bro-inputtest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-inputtest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# Inputs whose content is assembled rather than opened: an image sequence, a
# still held for a chosen length, `-stream_loop`, the concat demuxer, and a
# render that writes a run of files rather than one.
add_executable(ffmpeg-bro-seqtest tests/sequence_test.cpp)
target_link_libraries(ffmpeg-bro-seqtest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-seqtest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# A device is an input and recording is a job: an endless input reported as
# endless, a bounded capture that ends by itself, and a stopped one that still
# leaves a file with an index in it. Driven by `lavfi`, which is a device and
# exists on every machine.
add_executable(ffmpeg-bro-capturetest tests/capture_test.cpp)
target_link_libraries(ffmpeg-bro-capturetest PRIVATE ffmpeg-bro-core bro_video)
# libav's headers as well: what was recorded is checked by opening it and
# asking libavformat whether it can seek back to the start, which is what
# having an index means.
target_include_directories(ffmpeg-bro-capturetest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# The preview's cadence: which calls make a picture and for which moment. Every
# assertion is about the pair the rule makes — no picture without a take, no take
# without a picture — because each way of getting that pair stuck looked the same
# from the outside: sound playing on over a picture that never changed again.
add_executable(ffmpeg-bro-playbacktest tests/playback_test.cpp)
target_link_libraries(ffmpeg-bro-playbacktest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-playbacktest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# A data stream, read: which parser answers for which fourcc, what GPMF says,
# and — the bulk of it — what the parser does with a payload it is not allowed
# to trust. Truncated at every boundary, scribbled on header by header, nested
# two hundred deep and fed a megabyte of noise. The `tests/` directory is on the
# include path for `gpmf_write.h`, which is shared with the fixture generator so
# that the bytes damaged here are the bytes the fixture holds.
add_executable(ffmpeg-bro-datatest tests/data_test.cpp)
target_link_libraries(ffmpeg-bro-datatest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-datatest
                           PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/tests"
                                   "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# The file a scrub can be answered out of: a small all-keyframe transcode. Every
# assertion is against the file that came out rather than the request that went
# in, because the one property it exists for — a keyframe on every frame — is
# the one that two different encoder settings will quietly not produce.
add_executable(ffmpeg-bro-proxytest tests/proxy_test.cpp)
target_link_libraries(ffmpeg-bro-proxytest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-proxytest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# A soundtrack, read for where things happen in it: does the sensor bus find a
# moment, and is it *the* moment. Almost every assertion is a number of seconds
# against the fixture that was written with events at known ones — plus the one
# physical measurement in the feature, the dominant frequency of a tonal run.
add_executable(ffmpeg-bro-markstest tests/marks_test.cpp)
target_link_libraries(ffmpeg-bro-markstest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-markstest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# The same soundtrack, read for what was *said* in it. Most of it asserts things
# that need no weights on the disk: the framing recipe, and the two refusals in
# the order they have to happen in. tests/words_test.cpp says why that is most of
# what can go wrong.
add_executable(ffmpeg-bro-wordstest tests/words_test.cpp)
target_link_libraries(ffmpeg-bro-wordstest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-wordstest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# The GPU: what this machine has, whether a hardware decode is the same
# picture, and what each path costs. Most of it is a measurement rather than an
# assertion, and every assertion has to pass on a machine with no card at all.
add_executable(ffmpeg-bro-hwtest tests/hardware_test.cpp)
target_link_libraries(ffmpeg-bro-hwtest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-hwtest
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# Where the time in a seek goes: demuxer seek vs decode vs YUV->RGB.
add_executable(ffmpeg-bro-perftest tests/perf_test.cpp)
target_link_libraries(ffmpeg-bro-perftest PRIVATE ffmpeg-bro-core bro_video)
target_include_directories(ffmpeg-bro-perftest PRIVATE "${BRO_DIR}/src")

# Media to test against, generated rather than checked in — deterministic
# content, a known tone, and two files that differ in size, aspect, rate and
# length. See tests/make_fixture.cpp for why that matters.
add_executable(ffmpeg-bro-mkfixture tests/make_fixture.cpp)
target_link_libraries(ffmpeg-bro-mkfixture PRIVATE ffmpeg-bro-core)
# `gpmf_write.h` lives beside it: the telemetry fixture's payload is real GPMF
# and is built by the same code the parser test damages.
target_include_directories(ffmpeg-bro-mkfixture
                           PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/tests")
# It writes through the renderer's own Writer, so it needs libav's headers the
# way ffmpeg-bro-core does.
target_include_directories(ffmpeg-bro-mkfixture
                           PRIVATE "${BRO_DIR}/src" ${FFMPEG_INCLUDE_DIRS})

# ── ctest ─────────────────────────────────────────────────────────────────
#
# `ctest --test-dir build -C Release` runs everything. The fixtures are a
# CTest fixture in the literal sense: one setup test writes them and every
# other test declares that it needs them, so they are made once, before, and
# only when something is going to use them.
enable_testing()
set(FIXTURE_DIR "${CMAKE_CURRENT_BINARY_DIR}/fixtures")
set(FIXTURE_A "${FIXTURE_DIR}/landscape.mp4")
set(FIXTURE_B "${FIXTURE_DIR}/portrait.mp4")
# A file with **no audio stream in it at all**, which is not the same file as
# one whose soundtrack is quiet: it is the only thing that separates "the mix"
# from "a mix nothing feeds", and every screen in this application used to
# claim a soundtrack for it.
set(FIXTURE_SILENT "${FIXTURE_DIR}/silent.mp4")
# The mirror of it: sound and **no video stream at all**. A clip of one is an
# ordinary clip that contributes to the mix and to nothing else, and every
# screen in this application used to claim a picture for it — a black rectangle
# in the viewer, an empty filmstrip on the lane, a composite on the Write stage.
set(FIXTURE_SOUND "${FIXTURE_DIR}/sound.m4a")
# Pictures stored one way up and meant to be seen another, which is what every
# phone writes. Nothing here can be told from the pixels: it is a display matrix
# on the stream, and it is the only thing saying a 640x360 file is shown 360x640.
set(FIXTURE_ROTATED "${FIXTURE_DIR}/rotated.mp4")
# A stream that is neither picture, sound nor cues: a `gpmd` telemetry track
# beside an ordinary clip. Nothing decodes one, so the fourcc is its whole
# identity — a copy that drops the tag still writes a data track of the right
# length at the right times that the reader it was carried for cannot find.
set(FIXTURE_DATA "${FIXTURE_DIR}/telemetry.mp4")
# The one soundtrack here in which something happens: transients at 1, 3 and 5
# seconds and a 1000 Hz tone from 6.0 to 7.5, over a bed too quiet to be either.
# Every other fixture's sound is a continuous tone, which is exactly what a mix
# check wants and is useless for a detector — in a tone nothing ever happens, so
# "found nothing" and "was never called" are the same result.
set(FIXTURE_MARKS "${FIXTURE_DIR}/marks.m4a")
# The one picture here that is not H.264, and it is about *which decoder* a
# codec has rather than about AV1: this build's default AV1 decoder is libdav1d,
# which is software and can be pointed at no card at all, while the native `av1`
# decoder exists only to be driven through one. Every other fixture's codec has
# a single ordinary decoder that carries every hardware configuration, so
# nothing else here can tell "the card cannot decode this" from "the decoder
# this build reaches for cannot be given a card". Written only where the build
# that makes the fixtures has an AV1 encoder; the section that uses it skips.
set(FIXTURE_AV1 "${FIXTURE_DIR}/av1.mp4")

# A real camera file, if this machine has one. Nothing in the suite requires it
# — every section that uses it says what it found and skips otherwise — but a
# parser for somebody else's format is only really tested by somebody else's
# file, so there is a way to point at one.
set(GOPRO_FILE "" CACHE FILEPATH "a real GoPro .MP4 to check the gpmd parser against")
# The weights are not shipped and nothing here downloads them; brosoundml's
# scripts/download-parakeet.sh puts a checkpoint on disk. Absent, the sections of
# the `words` suite that need a real transcription say so and skip.
set(PARAKEET_DIR "" CACHE PATH "a Parakeet checkpoint directory to transcribe with")
set(SPEECH_FILE "" CACHE FILEPATH "a recording with speech in it, for the words suite")

add_test(NAME fixtures COMMAND ffmpeg-bro-mkfixture "${FIXTURE_DIR}")
set_tests_properties(fixtures PROPERTIES FIXTURES_SETUP media)

# The other thing a UI suite needs before it starts is *nothing left over*, and
# nothing of anybody else's. Every suite runs on a scratch profile of its own
# (BRO_APP_HOME, below the build), so its localStorage is neither the
# application's — the window keeps its own in bro.app.dataDir — nor a suite's
# running beside it under `ctest -j`. Both happened while the suites shared the
# app's one file: a suite's leftover `hstack` opened in a real session as a
# graph that would not run, and four suites failed under -j4 on what another
# had written. Wiped once before the run, so each suite starts from nothing.
set(UI_APP_HOME "${CMAKE_CURRENT_BINARY_DIR}/apphome")
add_test(NAME clean-storage COMMAND "${CMAKE_COMMAND}" -E rm -rf "${UI_APP_HOME}")
set_tests_properties(clean-storage PROPERTIES FIXTURES_SETUP storage)

# The plain arguments are files to put through the whole walk; the two named
# ones are the fixtures whose *point* is a single fact, so the fact is asserted
# by name rather than guessed at from a filename.
add_test(NAME decode COMMAND ffmpeg-bro-decodetest "${FIXTURE_A}"
         --rotated "${FIXTURE_ROTATED}" --sound-only "${FIXTURE_SOUND}")
add_test(NAME export COMMAND ffmpeg-bro-exporttest "${FIXTURE_A}" "${FIXTURE_B}")
add_test(NAME capabilities COMMAND ffmpeg-bro-captest "${FIXTURE_A}")
add_test(NAME inputs COMMAND ffmpeg-bro-inputtest "${FIXTURE_A}" "${FIXTURE_ROTATED}"
         "${FIXTURE_DIR}/cues.srt")
add_test(NAME sequences COMMAND ffmpeg-bro-seqtest "${FIXTURE_DIR}")
add_test(NAME playback COMMAND ffmpeg-bro-playbacktest "${FIXTURE_A}")
# The parser behind a data stream, and the hostile file it has to survive. The
# fixture carries real GPMF; an optional second argument is a real camera file,
# and the section that needs one says so and skips when there is none —
# `-DGOPRO_FILE=<path>` at configure time is how a machine that has one passes
# it in without checking a 4 GB file into anything.
add_test(NAME telemetry COMMAND ffmpeg-bro-datatest "${FIXTURE_DATA}" "${GOPRO_FILE}")
# Where things happen in a soundtrack. The first file is the only fixture here
# in which anything *does* — a continuous tone cannot separate a detector that
# found nothing from one that was never called. The second and third are the
# controls: a file with no audio stream at all, which has to be refused rather
# than answered with an empty list, and a six-second tone, which has to be one
# run and no transients.
add_test(NAME marks COMMAND ffmpeg-bro-markstest "${FIXTURE_MARKS}"
         "${FIXTURE_SILENT}" "${FIXTURE_SOUND}")
# What was *said* in a soundtrack, word by word. Most of this runs with no model
# on the disk and that is the point — the weights are not shipped, so a suite
# that needed them would be a suite nobody runs. What is checked without one is
# the framing recipe (a change to it moves every word in every future transcript)
# and the two refusals, including which of them comes first. `-DPARAKEET_DIR=` and
# `-DSPEECH_FILE=` at configure time turn on the sections that need a real run,
# the way `-DGOPRO_FILE=` does for the telemetry parser.
add_test(NAME words COMMAND ffmpeg-bro-wordstest "${FIXTURE_SILENT}"
         "${FIXTURE_SOUND}" "${PARAKEET_DIR}" "${SPEECH_FILE}")
add_test(NAME hardware COMMAND ffmpeg-bro-hwtest "${FIXTURE_A}" "${FIXTURE_AV1}")
# The proxy, which is the file a trim edge is dragged against. The portrait
# fixture is what makes "it keeps the shape it came from" a real assertion
# rather than one 16:9 restating another.
add_test(NAME proxy COMMAND ffmpeg-bro-proxytest "${FIXTURE_A}" "${FIXTURE_B}")
# The device it records from is `lavfi`, which produces its own pictures, so
# most of this needs no fixture at all. What does is the half about a file laid
# *over* a device — a title card is a file, and there has to be one — so the
# fixture directory is passed as well and those sections skip without it. It
# writes into out/, so it wants the source directory.
add_test(NAME capture COMMAND ffmpeg-bro-capturetest "out" "${FIXTURE_DIR}")
set_tests_properties(capture PROPERTIES TIMEOUT 300 FIXTURES_REQUIRED media
                     WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}")
# The third and fourth files are the two whose point is one fact each: a clip
# stored sideways has to play the right way up, and a clip with no picture in it
# has to be an ordinary clip. Both sections are skipped without them, which is
# what keeps this runnable by hand against two files.
add_test(NAME ui-player COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_player.js"
         -- "${FIXTURE_A}" "${FIXTURE_B}" "${FIXTURE_ROTATED}" "${FIXTURE_SOUND}")
# The Sources stage as the input editor: an input added by typing a path, a
# demuxer forced, an option set, a window cut, and every one of those printed
# before its own -i.
add_test(NAME ui-sources COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_sources.js"
         -- "${FIXTURE_A}")
# The GPU from the two places a person decides about it: which device an input
# decodes on, which encoder a stream is written with, and the one sentence that
# says a hardware decode is measured slower here than the CPU.
add_test(NAME ui-hardware COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_hardware.js"
         -- "${FIXTURE_A}")
# The second file has no audio stream in it and the third has no video stream,
# which are the two halves of the same question: what does this application
# write for a file that is missing one of the streams it takes for granted. The
# fourth is the other direction — a file with a stream this application had no
# row for at all.
add_test(NAME ui-export COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_export.js"
         -- "${FIXTURE_A}" "${FIXTURE_SILENT}" "${FIXTURE_SOUND}" "${FIXTURE_DATA}")
# Inputs that are assembled, from the drop that groups them to the Write stage
# that says what a run of files will be called. Takes the fixture *directory*
# rather than one file, because what it is about is a folder of frames.
add_test(NAME ui-sequence COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_sequence.js"
         -- "${FIXTURE_DIR}")
# What a render said, from av_log inside libav to a line somebody can read:
# the drain off the frame loop, a warning that is visible, and a measuring
# filter's values as a series over time.
add_test(NAME ui-report COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_report.js"
         -- "${FIXTURE_A}")
# Filters whose output is information, from putting one on the graph to acting
# on what it found: a measurement started, a plot drawn, a crop applied, a
# refusal shown instead of a silent rewrite, and the A/B comparison measured
# with psnr/ssim rather than judged by eye.
add_test(NAME ui-measure COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_measure.js"
         -- "${FIXTURE_A}")
# The three things people mean by subtitles, each of which is a different
# mechanism: a track beside the picture, a burn-in through libavfilter, and a
# file on its own. Takes the fixture *directory* because it needs the video and
# the cues that were written to go with it.
add_test(NAME ui-subtitles COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_subtitles.js"
         -- "${FIXTURE_DIR}")
# The whole edit as one object, round-tripped through a file. Takes two videos
# because the fact that matters most is an *identity* one — a graph node names
# `in3` and an anchor names `clip:7`, and both have to mean the same file and the
# same shot after the document has been opened over the top of a different edit.
# One file cannot tell a renumbering from a correct answer.
add_test(NAME ui-document COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_document.js"
         -- "${FIXTURE_A}" "${FIXTURE_B}")
# The render on the program monitor instead of the clips. One file: what this is
# about is the three things one element per clip cannot show, and all three of
# them are about the *canvas* rather than about which file is on it.
add_test(NAME ui-output COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_output.js"
         -- "${FIXTURE_A}")
# Searching a corpus of transcripts and putting what it finds on the timeline.
# It writes its own store beside the fixtures rather than reading the real one:
# a corpus is tens of gigabytes and is not in this repository, and the panel
# reads one fixed path that a suite must not overwrite.
add_test(NAME ui-find COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_find.js"
         -- "${FIXTURE_A}")
# Opening an edit of many clips without opening every file in it. One file, cut
# thirty times: what this is about is how many decoders are open, and that is the
# same question whether or not two clips read the same path.
add_test(NAME ui-load COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_load.js"
         -- "${FIXTURE_A}")
# The *other* application, over the same core: a phrase found, two moments put in
# the mix, all four card gestures driven with real mouse events, the document
# round-tripped, and a file written with sound in it. Note the app directory —
# this is `supercut/` rather than `ui/`, which is what makes it a second
# application rather than a mode of the first.
add_test(NAME supercut COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/supercut/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/supercut.js"
         -- "${FIXTURE_A}")
set_tests_properties(decode export capabilities inputs sequences playback hardware telemetry marks
                     words proxy
                     PROPERTIES FIXTURES_REQUIRED media TIMEOUT 900)
# The same, plus clean storage — the split is that a native test never loads
# `ui/`, so a workspace is nothing to do with it.
set_tests_properties(ui-player ui-sources ui-hardware ui-export ui-sequence ui-report
                     ui-measure ui-subtitles ui-document ui-output ui-find ui-load supercut
                     PROPERTIES FIXTURES_REQUIRED "media;storage" TIMEOUT 900)

# Needs no media at all: buildSpec()'s output is a plain object and the
# translation into a filter graph is a pure function of it. ui-graph is the
# same code from underneath — the model, the printer's chain rule and the
# round trip through storage, none of which has a printed form.
add_test(NAME ui-filtergraph COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_filtergraph.js")
# The Capture stage needs no media either — the device it records from is
# `lavfi`, which makes its own pictures. It writes into out/, so it wants the
# source directory.
add_test(NAME ui-capture COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_capture.js")
set_tests_properties(ui-capture PROPERTIES FIXTURES_REQUIRED storage TIMEOUT 600
                     WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}")
# ui-graph is mostly the model, which needs nothing, but the wiring gesture is
# a gesture: sockets have to be somewhere before a wire can be dragged between
# them, and nothing is anywhere until there is an edit to derive a graph from.
# So it takes a fixture and skips that half without one, which is what keeps it
# runnable by hand against a real file.
add_test(NAME ui-graph COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_graph.js"
         -- "${FIXTURE_A}")
# A document named at launch, as `ffmpeg-bro edit.fbro` opens one. The headless
# binary takes the launch file from FFMPEG_BRO_OPEN; the document is two clips
# of the first fixture, written here because the fixture's path is known here.
set(START_DOC "${CMAKE_CURRENT_BINARY_DIR}/start.fbro")
file(WRITE "${START_DOC}" "{\"format\":\"ffmpeg-bro\",\"version\":1,
 \"canvas\":{\"width\":1280,\"height\":720,\"fps\":30,\"layout\":\"stack\"},
 \"inputs\":[{\"path\":\"${FIXTURE_A}\",\"id\":\"in1\"}],
 \"clips\":[{\"id\":1,\"track\":0,\"start\":0,\"inPoint\":0,\"length\":2,\"input\":\"in1\"},
            {\"id\":2,\"track\":0,\"start\":2,\"inPoint\":4,\"length\":2,\"input\":\"in1\"}]}
")
add_test(NAME ui-open-start COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_open_start.js")
set_tests_properties(ui-open-start PROPERTIES FIXTURES_REQUIRED "media;storage" TIMEOUT 300
                     ENVIRONMENT "FFMPEG_BRO_OPEN=${START_DOC}")
# One media file named at launch is the player (ui/player.js).
add_test(NAME ui-open-player COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/ui_open_player.js")
set_tests_properties(ui-open-player PROPERTIES FIXTURES_REQUIRED "media;storage" TIMEOUT 300
                     ENVIRONMENT "FFMPEG_BRO_OPEN=${FIXTURE_A}")
set_tests_properties(ui-filtergraph PROPERTIES FIXTURES_REQUIRED storage TIMEOUT 300)
set_tests_properties(ui-graph PROPERTIES FIXTURES_REQUIRED "media;storage" TIMEOUT 300)

# The headless binary writes screenshots and renders relative to its working
# directory, and the tests read them back the same way.
set_tests_properties(export capabilities sequences hardware proxy ui-player ui-sources ui-hardware ui-export
                     ui-sequence ui-report ui-measure ui-subtitles ui-document ui-output ui-find supercut ui-graph
                     PROPERTIES WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}")

add_test(NAME actuate-nav COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_nav_topbar.js")
add_test(NAME actuate-compose-transport COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_compose_transport.js")
add_test(NAME actuate-compose-timeline COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_compose_timeline.js")
add_test(NAME actuate-compose-viewer COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_compose_viewer.js")
add_test(NAME actuate-sources COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_sources.js")
add_test(NAME actuate-capture COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_capture.js")
add_test(NAME actuate-graph COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_graph.js")
add_test(NAME actuate-export COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_export.js")
add_test(NAME actuate-shortcuts COMMAND ffmpeg-bro-headless
         "${CMAKE_CURRENT_SOURCE_DIR}/ui/" "${CMAKE_CURRENT_SOURCE_DIR}/tests/actuate/suite_shortcuts.js")
set_tests_properties(actuate-nav actuate-compose-transport actuate-compose-timeline actuate-compose-viewer
                     actuate-sources actuate-capture actuate-graph actuate-export actuate-shortcuts
                     PROPERTIES FIXTURES_REQUIRED "media;storage" TIMEOUT 300
                     WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}")

foreach(t ui-player ui-sources ui-hardware ui-export ui-sequence ui-report ui-measure ui-subtitles
          ui-document ui-output ui-find ui-load supercut ui-filtergraph ui-capture ui-graph ui-open-start ui-open-player
          actuate-nav actuate-compose-transport actuate-compose-timeline actuate-compose-viewer
          actuate-sources actuate-capture actuate-graph actuate-export actuate-shortcuts)
    set_property(TEST ${t} APPEND PROPERTY ENVIRONMENT "BRO_APP_HOME=${UI_APP_HOME}/${t}")
    # The scratch profile holds the suite's corpus too (`ui/root.js` `CORPUS`).
endforeach()

