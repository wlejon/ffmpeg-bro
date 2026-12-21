# The Manual

Stage-by-stage behavior reference for `ffmpeg-bro` and `supercut`, ordered along the FFmpeg pipeline. For the JS host surface driven by scripts and tests, see [api.md](../api.md).

| Guide | Covers |
|---|---|
| [How playback works](playback.md) | In-process decoding, why there is no proxy transcode, render monitor (`O`), and audio metering |
| [The document](document.md) | `.fbro` document format, persistence, and undo history |
| [Capture](capture.md) | Screens, cameras, microphones, live sessions, and multi-device recording |
| [Sources](sources.md) | Inputs, streams, demuxer/decoder options, remote URLs, and GPMF data tracks |
| [Finding the material](find.md) | Transcript corpus search (`/`) and placing hits on the timeline |
| [The timeline](timeline.md) | Clips, tracks, sync lock, When/Data/Marks lanes, generators, and cut edits |
| [The picture](picture.md) | Fit, scale, position, crop, and grid layout |
| [The graph](graph.md) | Node filtergraph (`-filter_complex`), previews, expressions, and folding |
| [Output](output.md) | Encode and Write stages: encoders, containers, stream copy, tee, and destinations |
| [Subtitles](subtitles.md) | Carrying, converting, burning in, extracting, and previewing subtitle tracks |
| [Rendering](rendering.md) | Packet path, command bar, render report (`R`), and measurement plots |
| [The card](card.md) | Hardware decode and encode probing and measurements |
| [The supercut application](supercut.md) | Dedicated speech-cutting window, four card gestures, and Line tab |
| [Keyboard](keyboard.md) | Shortcut tables for the workbench and standalone player |
| [Testing](testing.md) | Native, UI, actuation, and use-case test suites and how to run them |
| [Not yet](not-yet.md) | Inventory of current limitations and workarounds |

Also see [tools/README.md](../../tools/README.md) for headless CLI batch scripts (`supercut.js`, `pull_vod.js`, `transcribe.js`, `montage.js`).
