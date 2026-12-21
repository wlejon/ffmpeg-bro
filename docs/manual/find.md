[← The manual](README.md)

# Finding the material

`/` opens the Find panel over the Compose stage to search transcribed recordings in a corpus and add matching moments directly to the timeline.

For dedicated speech-cutting workflows, use [supercut](supercut.md) (which shares the same corpus library and matching rules). Use the workbench Find panel when inserting found moments into a larger timeline edit.

Find is available only when a corpus manifest exists (`build/corpus/find.json`). Build a corpus either from `supercut`'s Recordings tab or via [`tools/supercut.js`](../../tools/README.md):

```bash
ffmpeg-bro-headless ui/ tools/supercut.js -- build turk
```

Without a corpus manifest, `/` does nothing.

## Why it is not on the spine

The six-stage spine mirrors FFmpeg's pipeline (`Capture -> Sources -> Compose -> Graph -> Encode -> Write`). Finding is not an FFmpeg stage, so it opens as an overlay over Compose while keeping the timeline visible behind it.

## Words

Type a phrase to search across all recordings in the corpus (newest first).

- **Letter-stream matching**: Matches across flattened letters rather than strict token boundaries, so ASR spacing variations (`you cross`, `youcross`, `Ucross`) all match.
- **Word boundaries**: Enabled by default so `you cross` does not match inside `you crossing`. Check **inside longer words** to disable boundaries (so `cross` also matches `crossed` and `crossing`).
- **Alternates (`|`)**: `you cross|ucross` searches for either spelling in one query.
- **Deduplication**: Hits less than 2 seconds apart collapse into one moment.
- **Incremental results**: A progress bar under the note shows how far the search has walked. Results already displayed do not shift; wait for the bar to finish before assuming zero hits.

The panel uses the same `ui/phrase.js` and `ui/library.js` logic as `supercut` and `tools/supercut.js`.

## Talking

Finds continuous stretches of speech defined by silence gaps: runs of words where no gap exceeds **pause under**, lasting at least the minimum duration, sorted longest first. Widening the pause merges adjacent thoughts; narrowing it splits on hesitations.

## Playing and adding

- **Play (`▶`)**: Auditions the hit in the panel's single shared player (avoiding opening a decoder per row).
- **Add**: Appends the moment to the end of the timeline. Word hits include 1.5 s of padding on each side; talking runs are added at their exact boundaries. Multiple moments from the same recording share one input.
- **Missing media**: Recordings whose media files were deleted still appear in search counts (transcripts remain), with Play and Add disabled on those rows.
