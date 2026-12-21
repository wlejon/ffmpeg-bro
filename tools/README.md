[← The manual](../docs/manual/README.md)

# tools/

Headless CLI scripts run through `ffmpeg-bro-headless` against `ui/`. Most drive the application through `__ffmpegBro`, so renders use the same spec and pipeline as the Write stage.

Shared recording, download, and transcription logic lives in the UI-free [`corpus/`](../corpus/) modules (`vod.js`, `store.js`, `pull.js`, `srt.js`, `words.js`, `index.js`, `local.js`, `files.js`), shared by both `tools/` and the `supercut` app.

## Scripts

| Script | Purpose |
|---|---|
| [`supercut.js`](supercut.js) | Corpus management, transcription, phrase search, clip cutting, flipbook, and weave |
| [`pull_vod.js`](pull_vod.js) | Stream-copy one VOD or time window |
| [`transcribe.js`](transcribe.js) | Transcribe one file into word-timed cues |
| [`montage.js`](montage.js) | Cut a rhythmic montage of a phrase onto a beat grid |
| `corpus.js`, `clips.js`, `flipbook.js`, `weave.js`, `speech.js`, `transcript.js`, `drive.js` | Shared CLI helpers |

## `supercut.js` Verbs

Each verb is idempotent and skips work already completed by an earlier run:

```bash
ffmpeg-bro-headless ui/ tools/supercut.js -- model
ffmpeg-bro-headless ui/ tools/supercut.js -- adopt /path/to/interviews
ffmpeg-bro-headless ui/ tools/supercut.js -- list turk --last 5
ffmpeg-bro-headless ui/ tools/supercut.js -- pull turk --last 4 --skip 1
ffmpeg-bro-headless ui/ tools/supercut.js -- transcribe turk
ffmpeg-bro-headless ui/ tools/supercut.js -- build turk --last 4 --skip 1
ffmpeg-bro-headless ui/ tools/supercut.js -- status turk
ffmpeg-bro-headless ui/ tools/supercut.js -- phrases turk --n 3
ffmpeg-bro-headless ui/ tools/supercut.js -- search turk "you cross"
ffmpeg-bro-headless ui/ tools/supercut.js -- clips turk "you cross" --pad 2
ffmpeg-bro-headless ui/ tools/supercut.js -- flipbook turk "you cross" --hold 6
ffmpeg-bro-headless ui/ tools/supercut.js -- weave turk "you cross"
ffmpeg-bro-headless ui/ tools/supercut.js -- index turk
```

### Model & Local Footage

- **`model`**: Downloads the 2.5 GB Parakeet checkpoint from Hugging Face in resumable `.part` chunks into `models/parakeet`. Pass `--out DIR` to choose another path or `--again` to re-fetch.
- **`transcribe`**: Looks for a Parakeet checkpoint in:
  1. `models/parakeet` beside packaged binaries (or `../models/parakeet` beside a source checkout)
  2. `../brosoundml/weights/parakeet`
  3. `../bro/brosoundml/weights/parakeet`
  Pass `--model DIR` to override, or `--device cpu|cuda` to pick the backend explicitly. Runs at ~81x realtime on an RTX 4090 (a 6-hour recording takes ~5 minutes); CPU is much slower.
- **`adopt <dir>`**: Registers a local folder as a channel named after the directory without copying media files. All downstream verbs (`transcribe`, `search`, `clips`, `index`) work the same way.

### Corpus Layout

```text
build/corpus/<login>/channel.json          Channel metadata, newest first
build/corpus/<login>/<id>/media.mkv        Stream-copied video + audio (absent for adopted folders)
build/corpus/<login>/<id>/words.srt        Word-timed transcript (one cue per word)
build/corpus/<login>/<id>/state.json       Completion state (pull / transcribe)
build/corpus/<login>/clips/<phrase>/       Cached hit clips (<vodId>-<floor(at)>.mp4)
build/corpus/<login>/find.json             Per-channel manifest read by Find and supercut
build/corpus/find.json                     Index of all channels
```

`transcribe` updates the manifest on completion; `index <channel>` writes it standalone. Both [supercut](../docs/manual/supercut.md) (`./build/Release/supercut`) and the workbench [Find panel](../docs/manual/find.md) (`/`) read `find.json` and the `.srt` files directly, sharing phrase matching (`ui/phrase.js`) and corpus loading (`ui/library.js`).

Re-running `clips` skips already-cached hit files; pass `--out DIR` or clear the cached clips when changing `--pad` or `--tail`.

### Operational Notes

- **Why full video+audio is pulled**: Twitch's audio-only rendition is a separate transcode whose clock drifts in steps (measured +0.80 s to +2.57 s) relative to the 1080p60 rendition across ad breaks. Pulling the video rendition keeps word timestamps on the same clock as the frames.
- **Skip in-progress broadcasts**: Broadcasts Twitch is still finalizing download at ~1.2 MB/s vs. 14-40 MB/s for settled ones. Use `--skip 1` to pull older broadcasts first.
- **Concurrent pull and transcribe**: `pull` writes a partial file and only marks `state.json` complete when finished (`status` reports `partial` while in flight), so `transcribe` can run in parallel on completed recordings.

### Search, Flipbook, and Weave

- **Phrase ranking (`phrases <channel> --n 3`)**: Ranks spoken n-grams to surface recurring phrases and ASR spellings (e.g., `"you cross|ucross"`).
- **Search (`search`)**: Matches across flattened word streams (handling spacing variations like `you cross` / `youcross`) with word-boundary enforcement (`--loose` disables boundaries), `|` alternates, and `--spacing S` deduplication (default 2 s). Prints `twitch.tv/videos/...?t=...` links for verification.
- **Flipbook (`flipbook`)**: Renders one PNG per hit (`--into` seconds after word start, default `0.10`), keeps the stills beside the output for inspection, and encodes an image sequence (`--hold N` frames per hit). Silent (video only).
- **Weave (`weave`)**: Assembles a single utterance of the phrase with audio by taking the *i*-th *N*-th fraction of each of the *N* instances (preserving alignment across takes of different durations). Output length is the mean utterance duration; `--rounds R` cycles through instances *R* times. Saves a `.fbro` document beside the video for fine-tuning.
