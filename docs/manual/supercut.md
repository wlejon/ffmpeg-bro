[← The manual](README.md)

# The supercut application

`supercut` is a standalone single-window executable for finding spoken moments across long recordings and cutting them together:

```bash
./build/Release/supercut [document.fbro | recording] ...
```

It reads and writes its corpus in `build/corpus/` beside the executable (or `app/build/corpus/` in packaged builds), independent of the current working directory. All operations (downloading speech weights, pulling broadcasts, adopting local folders, transcribing, searching, cutting, and exporting) work directly in the UI; [`tools/supercut.js`](../../tools/README.md) runs the same store from the CLI.

## Shared vs. Separate from `ffmpeg-bro`

- **Shared**: Core `libav*` backend, clips/edits/speed/trim semantics, corpus and phrase search, render engine, and `.fbro` documents (a `.fbro` saved in `supercut` opens in `ffmpeg-bro` and vice versa).
- **Separate**: Dedicated UI with no stages, node graph, or encode form. Opening a multi-track workbench `.fbro` in `supercut` flattens all clips onto the single row in start-time order.

## Layout

- **Left (Finder)**: Four tabs: **Recordings** (Twitch lookup or local folders/files), **Words** (phrase search), **Talking** (continuous speech stretches), and **Line** (word-by-word sentence assembly). Every row has `▶`/`■` to audition and `+` to append to the mix.
- **Top bar (`N running`)**: Lists all background jobs across channels (downloads, transcriptions, stream-copy cuts, and scrub proxies) with progress and **Stop** where stoppable (`Esc` closes). Downloads (2 concurrent) and local cuts (2 concurrent) run in separate queues so cuts never wait behind downloads.
- **Right (Picture)**: Shows either the auditioned result, the clip under the playhead (silent while editing), or the live render while playing the mix (cached for 30 s after stopping for instant resume).
- **Bottom (Mix)**: Single row of filmstrip + waveform cards on a time ruler. Drag the divider above to resize; mouse wheel zooms around the pointer (`+`, `-`, `0`/`Fit`).

## Acquiring & Transcribing Recordings

### Twitch Broadcasts

Type a channel login on **Recordings** and click **Look up** (lists the 20 newest broadcasts without downloading):
- **Get**: Resumable stream-copy download into `build/corpus/`. Interrupted downloads resume from the last whole second and join on completion (`joining` cannot be stopped).
- **Transcribe**: Runs Parakeet transcription one recording at a time (remaining jobs show `queued`). Words become searchable in **Words** and **Talking** as soon as transcription completes.
- **Checkboxes**: Control which transcribed recordings are searched (**All** re-enables all; at least one stays checked).

### Speech Model Weights

**Transcribe** requires a Parakeet checkpoint in one of three paths:
1. `models/parakeet` beside the binary (or `../models/parakeet` in a source checkout)
2. `../brosoundml/weights/parakeet`
3. `../bro/brosoundml/weights/parakeet`

Without weights, **Get model** downloads the 2.5 GB checkpoint (resumable and stoppable) into the first location, or **Model...** selects an existing directory on disk.

### Local Footage

- **Folder...**: Registers a folder as a channel named after the directory without copying files (**Re-scan** picks up new files).
- **Files...**: Adds individual files to the `local` channel without copying.
- **Transcribe all N**: Queues all untranscribed recordings in the active channel.
- **Read again**: Re-transcribes older transcripts that lacked per-word end times.

## Cuts & Scrub Proxies

Clicking `+` (or **Add all N**) places the clip immediately and starts two background steps under `build/cuts/`:
1. **Stream-copy cut**: Extracts the hit with 10 s handles on either side (~70 ms on local files) so the mix becomes compact and self-contained (e.g., 13 cuts from four 6-hour VODs take ~270 MB). Cuts are referenced by `.fbro` documents; deleting `build/cuts/` breaks documents pointing to them.
2. **All-keyframe 720p scrub proxy (`-p720.mkv`)**: Built for cuts under 5 minutes (~3 s per cut) to drop scrub latency from ~50 ms to ~7 ms. Used only for editing preview (never rendered from) and safe to delete (regenerated automatically).

## The Four Card Gestures

Non-modal grab targets directly on each card:

| Grab Target | Action |
|---|---|
| **Top grip** | Drag sideways to reorder |
| **Left / right edge** | Ripple trim (snaps to the playhead; always closes gaps) |
| **Picture body** | Slip source footage inside the card (right = earlier footage) |
| **Rate badge** | Change speed (`0.05x`-`20x`, keeping footage and resizing the card; turns orange when not `1.00x`) |

Right-click a card for **Go to its start**, **Move to the start**, **Move earlier**, **Move later**, **Move to the end**, and **Remove**.

## Finding Talking, Yelling, and Activated Speaking

The **Talking** tab groups unbroken stretches of speech by **pause under** (default 2 s) and minimum duration, with three ranking modes:

| Mode | Ranks By |
|---|---|
| **Longest stretches** | Duration |
| **Activated / fast pace** | Words per second (above **faster than** floor) |
| **Yelling / high energy** | Text cues (`!`, ALL CAPS, pace), then acoustically re-ranks the top 24 stretches (adding the `loud` badge) |

In the **Words** tab, searching `!` matches all exclaimed words, and `stop!` matches exclaimed takes of `stop`.

## The Line Tab

Assembles a spoken sentence word-by-word from the corpus before adding it to the mix:
- **Type**: Enter a sentence (punctuation inserts rests: `,` short, `.` long, newline longest; `"two words"` matches a phrase; `a|b` matches alternates; autocomplete with `↑`/`↓`/`Tab`).
- **Audition**: `Enter`, **Say**, or `Space` plays the line (`loop` repeats). Each word selects its cleanest take and snaps its start to the nearest measured acoustic onset in the background.
- **Tune**: Click any word to open its take picker and cut-point waveform. Drag across multiple words (or `Shift`-click) to form a **section** with shared **pace**, **gain**, **match levels**, and **other takes**.
- **On a beat**: Quantizes words and rests to a musical grid (**tempo** / **Tap**, steps per beat, beats per bar).
- **→ Mix (`Ctrl+Enter`)**: Inserts the line into the mix (untick **hold** to insert black instead of muted speaker holds during rests). Re-pressing updates changed clips in place. The line persists across sessions in local state, not inside `.fbro`.

| Line Gesture / Key | Action |
|---|---|
| Click word | Select and play |
| `[` `]` or take button (`‹`/`›` pages) | Switch take |
| Drag waveform bars | Move start/end cut points (drag between to slip) |
| `,` `.` (`Shift`: 25 ms) | Nudge word start by 5 ms |
| Drag right edge / gap / top edge | Adjust word end / rest length / word order |
| Double-click word or `Enter` | Edit word text |
| `Delete` | Remove word or section |

## Exporting & Single-Instance

**Render** (`Ctrl+R`) exports H.264 + AAC to MP4 at the first clip's canvas size and frame rate (**Show** opens the output folder). For custom codecs or filters, save `.fbro` and open it in [ffmpeg-bro](output.md). Single-instance handoff and the window padlock work identically to `ffmpeg-bro` (see [One window, or several](document.md#one-window-or-several)).

## Keys

| Key | Action |
|---|---|
| `Space` | Play / stop mix (or stop auditioning row) |
| `Home` `End` | Jump to start / end |
| `←` `→` (`Shift`: 1 s) | Step frame (on Line tab: previous / next word; `Shift` selects section) |
| `+` `-` `0` | Zoom mix in / out / fit |
| `M` | Mute |
| `Delete` | Remove selected clip (ripple) or Line word/section |
| `/` | Focus search box |
| `Esc` | Close running-jobs list (on Line tab: clear selection) |
| `Ctrl+S` `Ctrl+O` `Ctrl+R` | Save, open, render |
| `L` (Line tab) | Loop line or section |
| `[` `]` / `,` `.` (Line tab) | Previous/next take / nudge 5 ms (`Shift`: 25 ms) |
| `Ctrl+Enter` (Line tab) | Send line to mix |

## Batch CLI

For overnight pulls or large folders, use [`tools/supercut.js`](../../tools/README.md) against the same store:

```bash
ffmpeg-bro-headless ui/ tools/supercut.js -- pull turk --last 5
ffmpeg-bro-headless ui/ tools/supercut.js -- transcribe turk --last 5
ffmpeg-bro-headless ui/ tools/supercut.js -- adopt /path/to/interviews
ffmpeg-bro-headless ui/ tools/supercut.js -- transcribe interviews
```

Do not pull the same recording simultaneously in both `supercut` and `tools/supercut.js` (partial files in flight are not coordinated across processes).
