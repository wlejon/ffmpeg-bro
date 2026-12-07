// What was said in a soundtrack, and how to find a word in six hours of it.
//
// A Twitch VOD is the case this exists for. Six hours of somebody talking is a
// recording nobody will scrub through, and neither of the two lanes that already
// read a soundtrack helps: a waveform says where it is loud and `ui/marks.js`
// says where something happened, and neither can find the minute somebody said
// a name. `bro.ffmpeg.transcribe` is the other half — Whisper over a soundtrack
// libav decoded, on a thread (`src/native/transcribe.h`) — and this is the model
// between it and the screen.
//
// **A transcript is a search hint. It is never the cut.** The most important
// line in this file, and it is not a matter of taste. The audio-only and the
// video renditions of a Twitch VOD do not share a zero — measured at +0.80 s,
// +2.21 s and +2.57 s at three points of one recording, and a *step* rather than
// a drift, because an ad break is discontinuous in one and not the other. A
// transcript read from the cheap audio-only copy therefore carries that
// rendition's seconds, and a cut placed on a word boundary would be placed on
// the wrong file's clock. `ui/inputs.js` carries `sameClock` for exactly this.
// So a hit moves the *playhead* and a human agrees; nothing here trims anything.
//
// Three decisions it shares with `ui/marks.js`, arrived at for the same reasons,
// which is why this file is shaped like that one.
//
// **A transcript belongs to an input, not to a clip.** The speech is in the
// file: two clips cut from one recording are two views of one set of words, and
// reading it twice would decode the same soundtrack twice for the same answer.
// So it is keyed by input, and a hit reaches the timeline through each clip's
// own placement and speed with `timelineTime` — the same map the waveform, the
// Data lane and the Marks lane use.
//
// **It is not in the document**, for the reason `peaks` is not: derived from a
// file, and a second read gives the same answer. Not in `ui/.storage.json`, not
// on the undo track.
//
// **The read is asked for and never automatic.** Not because it is expensive to
// start but because it is expensive to run: measured at 4x realtime on an RTX
// 4090 with whisper-large-v3, so a six-hour VOD is about ninety minutes of GPU.
// Nothing should spend that without being asked.
//
// And one decision that is this file's alone, because the underlying read is
// unlike every other one on that surface. **A transcript arrives while it is
// being made.** `bro.ffmpeg.transcribe.reads.poll` answers with the words so far
// rather than with nothing, so `tickTranscripts` takes the result on *every*
// poll and not only at the end — which is what makes a six-hour recording
// searchable seconds after the press instead of ninety minutes after it. It is
// also why `read` is carried and shown: without it there is no way to tell "the
// last hour is silent" from "the last hour has not been read yet", and a search
// that quietly meant the second while looking like the first would be worse than
// no search at all.

import { changed, timelineTime } from './project.js';
import { asInput, hasSound } from './inputs.js';
import { copyRowsOf } from './export/copy.js';
import { speechModel, startModel, pollModel, stopModel, modelNote, fetching } from './speech-model.js';

if (typeof bro !== 'undefined' && bro.ffmpeg && bro.ffmpeg.transcribe && !bro.ffmpeg.transcript) {
    bro.ffmpeg.transcript = bro.ffmpeg.transcribe;
}
function transcribeReads() {
    const api = (typeof bro !== 'undefined' && bro.ffmpeg)
        ? (bro.ffmpeg.transcript || bro.ffmpeg.transcribe)
        : null;
    return api ? api.reads : null;
}

// ── which reader ───────────────────────────────────────────────────────────
//
// **Parakeet unless a Whisper folder was chosen.** This window and supercut read
// speech two ways: here Whisper, with a folder somebody had to find and pick and
// nothing to fetch one with, and in supercut Parakeet, word-timed, with a `Get
// model` press. The Graph stage's Find said "no model chosen" on a machine
// whose supercut was transcribing at 16x realtime. So the read here is the
// Parakeet one wherever `ui/speech-model.js` finds a checkpoint — the one
// supercut fetched, or any of the places it looks — and the same `Get model`
// is offered where there is none. A Whisper folder picked with `Model…` is
// still honoured: it is the one that is told a language, which Parakeet is not.
//
// Parakeet answers words, not segments, and everything below reads segments, so
// a words read is grouped into them (`segmentsOf`): at a pause, at the end of a
// sentence, or at a length a line can show.

function wordsReads() {
    return (typeof bro !== 'undefined' && bro.ffmpeg && bro.ffmpeg.words)
        ? bro.ffmpeg.words.reads : null;
}

/// What a read will be made with: `{ kind, model }`, or null when neither a
/// Whisper folder has been chosen nor a Parakeet checkpoint can be found.
export function reader() {
    if (modelDir) return { kind: 'whisper', model: modelDir };
    const p = speechModel();
    return p ? { kind: 'words', model: p } : null;
}

/// The reader's name for a line: "Parakeet 0.6b-v3", a Whisper folder's name.
export function readerName() {
    const r = reader();
    if (!r) return '';
    const leaf = r.model.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    return r.kind === 'words' ? `Parakeet ${leaf}` : leaf;
}

const readsOf = (e) => (e && e.kind === 'words' ? wordsReads() : transcribeReads());

/// A pause this long ends a segment, as does a sentence's end once a segment
/// has a few words, and a segment never runs past `SEG_MAX` words.
const SEG_GAP = 0.8;
const SEG_MAX = 30;

/// Parakeet's words as Whisper-shaped segments, so search and the panels read
/// one shape. A phrase is searched within a segment, so a segment is cut where
/// speech is — at a pause or a full stop — rather than every N words.
export function segmentsOf(words) {
    const out = [];
    let cur = null;
    for (const w of words || []) {
        const text = String(w.text || '').trim();
        if (!text) continue;
        if (cur && (w.start - cur.end > SEG_GAP || cur.n >= SEG_MAX)) { out.push(cur); cur = null; }
        if (!cur) cur = { start: w.start, end: w.end, text: '', n: 0 };
        cur.text += (cur.text ? ' ' : '') + text;
        cur.end = w.end;
        cur.n++;
        if (/[.!?]["')\]]*$/.test(text) && cur.n >= 4) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    return out.map(({ start, end, text }) => ({ start, end, text }));
}

// ── getting one ────────────────────────────────────────────────────────────

/// The download in flight or last made, `ui/speech-model.js`'s job, or null.
let fetchJob = null;
let fetchSaid = '';

/// Fetch the Parakeet checkpoint (2.5 GB) into the first place the search
/// looks, resuming what an earlier press left. Returns at once.
export function getModel() {
    if (fetchJob && fetching(fetchJob)) return fetchJob;
    fetchJob = startModel();
    changed('transcript');
    return fetchJob;
}
export function stopGettingModel() { if (fetchJob) stopModel(fetchJob); }
export function gettingModel() { return !!fetchJob && fetching(fetchJob); }
/// One line about the download, or '' when there is none to speak of.
export function gettingNote() {
    return fetchJob && fetchJob.state !== 'skipped' && fetchJob.state !== 'done'
        ? modelNote(fetchJob) : '';
}

/// Called from `tickTranscripts`: a redraw when the download's line changes
/// (a percent, not every byte), and the search looked at again when it lands.
function tickFetch() {
    if (!fetchJob) return false;
    pollModel(fetchJob);
    const said = `${fetchJob.state} ${gettingNote()}`;
    if (said === fetchSaid) return false;
    fetchSaid = said;
    return true;
}

/// A poll's result in the one shape: segments, however it was read.
function asSegments(e, result) {
    if (!result || e.kind !== 'words') return result;
    return {
        streamIndex: result.streamIndex, duration: result.duration, read: result.read,
        total: result.total, truncated: result.truncated,
        words: result.words.length,
        segments: segmentsOf(result.words),
    };
}

/// Every read, in flight or finished, by input id.
///
/// `{ inputId, id, state, elapsed, error, result }` where `state` is
/// `reading` | `done` | `failed` | `stopped`, and `result` is the growing
/// transcript. Held here rather than on the input for `ui/marks.js`'s reason:
/// several views want the same object, and hanging it off the input would put a
/// derived answer inside the thing `ui/document.js` walks.
const reads = new Map();

/// Inputs waiting their turn to be read, after `transcribeAll`. One read at a
/// time and the rest in line: a project cut out of a VOD is dozens of short
/// files, and starting a read on each at once would load the speech model as
/// many times over and finish none of them sooner.
const waiting = [];

/// Read every one of these that has not been read, one after another.
export function transcribeAll(inputs) {
    if (!reader()) return;
    const queued = new Set(waiting.map((i) => i.id));
    for (const input of inputs)
        if (!reads.has(input.id) && !queued.has(input.id) && worthReading(input)) waiting.push(input);
    startNext();
    changed('transcript');
}

/// How many are still waiting their turn.
export function waitingCount() { return waiting.length; }

/// Stop the read under way and every one waiting for it, keeping what was read.
export function stopAll() {
    waiting.length = 0;
    for (const e of reads.values()) if (e.state === 'reading') stopTranscribing(e.inputId);
    changed('transcript');
}

function startNext() {
    for (const e of reads.values()) if (e.state === 'reading') return;
    while (waiting.length) {
        const input = waiting.shift();
        if (reads.has(input.id)) continue;
        // One refused on the spot (no soundtrack after all) is not a turn.
        if (transcribe(input).state === 'reading') return;
    }
}

/// Where the weights are. One string, and it is deliberately not a constant
/// buried in the call: a user with large-v3 on one disk and tiny on another is
/// choosing between quality and time, which is a real choice, and the Sources
/// stage offers it.
///
/// Empty means nothing has been chosen and the control says so. It is *not*
/// defaulted to a guess at a path — a wrong guess produces "there is no
/// '<path>/config.json'" pointing at a directory the user never named, which
/// reads as a bug in the application rather than as a thing to go and fix.
///
/// **Remembered between runs**, under a key of its own the way `ui/measure.js`
/// keeps its toggle: the weights are a 3 GB directory somebody put on a
/// particular disk once, it is a property of the machine rather than of the
/// edit, and finding it again on every launch is the difference between a
/// feature you use and one you mean to. Not in the document for the reason a
/// transcript is not in it — a `.fbro` opened on another machine would name a
/// path that is not there. Version-tolerant on the way in, like every other
/// read of persisted state here: whatever is under the key becomes a string or
/// becomes nothing.
const MODEL_KEY = 'ffmpeg-bro.transcript';

let modelDir = readModelDir();

function readModelDir() {
    try {
        const saved = localStorage.getItem(MODEL_KEY);
        const blob = saved ? JSON.parse(saved) : null;
        return blob && typeof blob === 'object' && typeof blob.model === 'string'
            ? blob.model : '';
    } catch (e) {
        return '';         // never set, or written by a shape that is not this one
    }
}

/// Which language the model is told it is hearing. Whisper does not detect here;
/// it is told, and being told the wrong one produces confident nonsense rather
/// than an error, which is why this is offered rather than assumed.
let language = 'en';

export function modelPath() { return modelDir; }
export function useModel(path) {
    modelDir = String(path || '');
    // Written on the press rather than at the read, `ui/measure.js`'s rule and
    // for its reason: a path chosen and never transcribed with is still the
    // path this machine has, and losing it would be the friction all over
    // again. An object under the key so a second thing about transcribing has
    // somewhere to go without a migration.
    try { localStorage.setItem(MODEL_KEY, JSON.stringify({ model: modelDir })); }
    catch (e) { /* not fatal: the path still holds for this run */ }
    changed('transcript');
}
export function languageUsed() { return language; }
export function useLanguage(code) { language = String(code || 'en'); changed('transcript'); }

/// Is there anything in this input to transcribe? The same test `ui/marks.js`
/// asks, and the same answer: a file with no soundtrack is refused by name on
/// the read, but there is no reason to offer the press.
export function worthReading(input) {
    return hasSound(input);
}

/// The read for one input, whatever state it is in, or null.
export function readOf(inputId) { return reads.get(inputId) || null; }

/// Start transcribing one, or do nothing if it is already in flight.
///
/// Returns the entry, and an entry exists from the moment the press lands, so a
/// card can say "listening" rather than staying blank — `ui/marks.js`'s rule.
export function transcribe(input) {
    const have = reads.get(input.id);
    if (have && have.state === 'reading') return have;

    const using = reader();
    const entry = {
        inputId: input.id,
        id: 0,
        kind: using ? using.kind : '',
        state: 'reading',
        elapsed: 0,
        error: '',
        result: null,
    };
    if (!using) {
        entry.state = 'failed';
        entry.error = 'there is no speech model — Get model fetches one';
        reads.set(input.id, entry);
        changed('transcript');
        return entry;
    }
    try {
        // **The input whole, not its path**, through `ui/inputs.js`'s own
        // `asInput`: a soundtrack read out of a file opened with a forced
        // demuxer, a `-probesize` or an `-ss` is a different soundtrack, and
        // what is transcribed has to be what would be rendered. `ui/marks.js`
        // says the same and for the same reason.
        entry.id = readsOf(entry).start(asInput(input), using.kind === 'whisper'
            ? { model: using.model, language }
            : { model: using.model });
    } catch (e) {
        entry.state = 'failed';
        entry.error = String((e && e.message) || e);
    }
    reads.set(input.id, entry);
    changed('transcript');
    return entry;
}

/// Ask a read to stop, keeping what it has. Distinct from `dropTranscript`: the
/// words already found are worth having and a six-hour read is a thing somebody
/// will genuinely change their mind about half way through.
export function stopTranscribing(inputId) {
    const e = reads.get(inputId);
    if (!e || e.state !== 'reading' || !e.id) return;
    try { readsOf(e).cancel(e.id); } catch (err) { /* already gone */ }
}

/// Give up on one and forget it.
///
/// The `forget` here is **required** rather than tidy, unlike every other read
/// on that surface: a finished transcribe keeps answering its poll (so a growing
/// answer does not vanish on the frame after it completes), so nothing else ever
/// releases it. See the top of `src/native/bindings_transcribe.cpp`.
export function dropTranscript(inputId) {
    const e = reads.get(inputId);
    if (!e) return;
    if (e.id) {
        try { readsOf(e).forget(e.id); } catch (err) { /* already gone */ }
    }
    reads.delete(inputId);
    changed('transcript');
}

/// Drop every read whose input is not in this list any more. One call from one
/// place, for `ui/marks.js` `retain()`'s reason.
export function retain(inputIds) {
    const keep = new Set(inputIds);
    for (let i = waiting.length - 1; i >= 0; i--) if (!keep.has(waiting[i].id)) waiting.splice(i, 1);
    for (const e of [...reads.values()])
        if (!keep.has(e.inputId)) dropTranscript(e.inputId);
}

/// Take in whatever the reads in flight have to say. Called once a frame.
///
/// **Unlike `tickMarks`, the result is taken on every poll and not only at the
/// end**, because a transcript is useful before it is finished — that is the
/// whole feature. Otherwise this is that function's shape: a poll answering
/// `null` is terminal, the state is written once, and it returns true only when
/// something changed, because a read that merely advanced its clock is not a
/// redraw.
export function tickTranscripts() {
    let moved = tickFetch();
    for (const e of reads.values()) {
        if (e.state !== 'reading') continue;
        let p = null;
        try { p = readsOf(e).poll(e.id); } catch (err) { p = null; }
        if (!p) {
            e.state = 'failed';
            e.error = e.error || 'the read went away before it answered';
            moved = true;
            continue;
        }
        e.elapsed = p.elapsed;
        // Growing. Compared by segment count rather than by identity, because
        // the poll builds a fresh object every frame and `!==` would be true
        // forever — which would mark every derived view for redraw on every
        // frame for ninety minutes.
        // A words read by its word count, and grouped only when it grew.
        const count = (r) => (!r ? -1 : e.kind === 'words' ? r.words : r.segments.length);
        const size = (r) => (!r ? -1 : e.kind === 'words' ? r.words.length : r.segments.length);
        if (p.result && size(p.result) !== count(e.result)) {
            e.result = asSegments(e, p.result);
            moved = true;
        }
        if (p.reading) continue;
        e.state = p.state;
        if (p.result && size(p.result) !== count(e.result)) e.result = asSegments(e, p.result);
        if (p.state !== 'done')
            e.error = p.error || (p.state === 'stopped' ? 'stopped' : 'will not read');
        moved = true;
    }
    if (moved && waiting.length) startNext();
    if (moved) changed('transcript');
    return moved;
}

// ── how it is going ───────────────────────────────────────────────────────

/// Which device a transcription will run on, and whether this build could ever
/// use a card. `{ backend, available, compiled }`.
///
/// **`bro.gpu` and not a number this repository works out**, which is the "ask
/// libav" convention one layer over — the same one `transcribe.cpp`'s
/// `deviceFor` follows when it asks brotensor rather than deciding. bro's own
/// documentation names this "the device the ML loaders default to, so it is the
/// honest signal for *will this be slow*", and `bro.stt` and this binding pick
/// by the same precedence, so what it reports is what a read will land on.
///
/// **Why it is on the screen at all.** The difference between GPU and CPU is
/// roughly 4.0x realtime against ~0.05x — ninety minutes against several days
/// for a six-hour VOD — and depends on whether a GPU driver is available on the
/// machine. Without this readout, the symptom of CPU fallback is a progress
/// line that does not visibly move. That is not a state this application
/// should leave anybody to work out.
///
/// Read once. bro's properties are lazy getters over a driver probe, and this is
/// asked from a row that redraws on the frame loop.
let compute = null;

export function computeDevice() {
    if (compute) return compute;
    let backend = '', available = false, compiled = [];
    try {
        backend = String(bro.gpu.backend || '');
        available = !!bro.gpu.available;
        compiled = (bro.gpu.compiledBackends || []).slice();
    } catch (e) {
        // No `bro.gpu` at all is an engine older than the one this was written
        // against. Reporting nothing is right: an empty string prints no device
        // rather than a wrong one.
    }
    compute = { backend, available, compiled };
    return compute;
}

/// Why a read is as fast as it is, or '' when there is nothing to say.
///
/// One sentence, and it is a **statement** in `ui/export/explain.js`'s sense
/// rather than an explanation: it is the answer to a question somebody is
/// holding right now, it changes with the machine, and it is never folded away.
export function whySlow() {
    const c = computeDevice();
    if (c.available) return '';
    const couldHave = c.compiled.some((b) => b !== 'cpu');
    return couldHave
        ? 'on the CPU — this build has a GPU backend but no usable device was found'
        : 'on the CPU — this build has no GPU backend in it, so a large model is ' +
          'days rather than minutes';
}

/// How a read is going, as numbers rather than as a sentence.
///
/// `{ read, duration, rate, left, done }` — `rate` is **x realtime**, which is
/// the one number that makes a long read legible: 4.0x says a six-hour recording
/// is ninety minutes and 0.05x says it is not going to finish today, and neither
/// is knowable from a percentage that has not visibly moved. `left` is the
/// estimate that follows from it, in seconds, and both are null until there is
/// enough to divide by — a rate computed over the first half-second is the model
/// loading, not the model reading.
///
/// **Measured rather than assumed**, which is why it is `read / elapsed` and not
/// a constant per device: what a card does with large-v3 depends on the card,
/// and the number somebody wants is the one their machine is doing.
export function progressOf(entry) {
    const r = entry && entry.result;
    const read = (r && r.read) || 0;
    const duration = (r && r.duration) || 0;
    const el = (entry && entry.elapsed) || 0;
    // Six seconds is about what large-v3 takes to reach the card, so a rate
    // before then is the load divided by itself.
    const rate = el > 6 && read > 0 ? read / el : null;
    const left = rate && duration > read ? (duration - read) / rate : null;
    return { read, duration, rate, left, done: duration > 0 && read >= duration - 0.5 };
}

/// A duration as something to be read at a glance, over the range this deals in
/// — seconds to days. `ui/find/stack.js` has the same job for a *candidate* and
/// deliberately not the same function: that one stops at hours because a clip
/// does, and a transcription estimate that could not say "2 days" would be
/// hiding the one answer worth acting on.
export function showLeft(s) {
    if (!(s > 0)) return '';
    if (s < 90) return `${Math.round(s)}s`;
    if (s < 5400) return `${Math.round(s / 60)} min`;
    if (s < 172800) return `${(s / 3600).toFixed(1)} h`;
    return `${(s / 86400).toFixed(1)} days`;
}

// ── finding a word ────────────────────────────────────────────────────────

/// Fold a string for comparison. Case and the punctuation Whisper attaches to
/// words — a transcript says "Ashes," and somebody searching types "ashes" — but
/// **not** the spaces, because collapsing those would make "on air" match
/// "onair" and a phrase search is the main thing this is for.
function fold(s) {
    return String(s || '')
        .toLowerCase()
        .replace(/[.,!?;:"'()\[\]{}…—–-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/// Every place `phrase` was said, over every transcript there is.
///
/// A hit is `{ inputId, start, end, text, at }` where `at` is a *character*
/// offset into the folded segment text — enough for a list to show the phrase in
/// its sentence, and deliberately not a time within the segment. Whisper times a
/// *segment*, not a word: claiming a second-accurate position for a word inside
/// a six-second phrase would be this file inventing a measurement, which is the
/// same failure `ui/marks.js` refuses when it will not call a gate a voice.
///
/// Searching only what has been read is not a caveat to hide — `coverage()` is
/// what a caller shows beside the count.
export function search(phrase) {
    const want = fold(phrase);
    const hits = [];
    if (!want) return hits;
    for (const e of reads.values()) {
        if (!e.result || !e.result.segments) continue;
        for (const s of e.result.segments) {
            const hay = fold(s.text);
            let from = 0;
            for (;;) {
                const at = hay.indexOf(want, from);
                if (at < 0) break;
                hits.push({
                    inputId: e.inputId,
                    start: s.start,
                    end: s.end,
                    text: s.text,
                    at,
                });
                from = at + want.length;
            }
        }
    }
    hits.sort((a, b) => (a.inputId === b.inputId
        ? a.start - b.start
        : String(a.inputId).localeCompare(String(b.inputId))));
    return hits;
}

/// Every place `phrase` was said **in one recording**, which is what a rule on
/// the Find stage asks (`ui/find/nodes.js`).
///
/// `search()` above answers over every transcript there is, which is right for a
/// box on a card that means "anywhere". A `Said` node is wired to one recording
/// and must not quietly find hits in another — a stack whose candidates came
/// from two files when one was asked for is a montage with a stranger in it.
///
/// `whole` matches on word boundaries, and it is offered rather than assumed
/// because both are wanted: looking for `insane` and being given `insanely` is
/// usually right and sometimes exactly wrong, and only the person searching
/// knows which. The boundary is against the *folded* text, where punctuation has
/// already become spaces, so "yeah," and "yeah" are one word either way.
export function searchIn(inputId, phrase, whole = false) {
    const want = fold(phrase);
    const hits = [];
    const e = reads.get(inputId);
    if (!want || !e || !e.result || !e.result.segments) return hits;
    for (const s of e.result.segments) {
        const hay = fold(s.text);
        let from = 0;
        for (;;) {
            const at = hay.indexOf(want, from);
            if (at < 0) break;
            from = at + want.length;
            if (whole) {
                const before = at === 0 ? ' ' : hay[at - 1];
                const after = from >= hay.length ? ' ' : hay[from];
                if (before !== ' ' || after !== ' ') continue;
            }
            hits.push({ inputId, start: s.start, end: s.end, text: s.text, at });
        }
    }
    return hits;
}

/// What has been read of **one** recording, as `{ read, duration }`, or null
/// when nothing has transcribed it at all.
///
/// Null and `{read: 0}` are different answers and the distinction is the one
/// `coverage()` exists to make one level up: nothing has listened to this file
/// is a press somebody has not made, and a transcript that has read none of it
/// yet is a press they made a moment ago. A card that showed the same words for
/// both would be telling somebody to do what they have already done.
export function coverageOf(inputId) {
    const e = reads.get(inputId);
    if (!e || !e.result) return null;
    return { read: e.result.read || 0, duration: e.result.duration || 0 };
}

/// How much of everything there is to search has actually been searched, as
/// `{ read, duration }` in seconds summed over every transcript.
///
/// Shown beside a result count, always. A search that found nothing over the
/// first ten minutes of a six-hour recording and a search that found nothing
/// over all of it are completely different answers, and a count alone cannot
/// tell them apart.
export function coverage() {
    let read = 0, duration = 0;
    for (const e of reads.values()) {
        if (!e.result) continue;
        read += e.result.read || 0;
        duration += e.result.duration || 0;
    }
    return { read, duration };
}

/// Where a hit lands on the timeline, given the clips. A hit is on the *input's*
/// clock, so it appears once per clip that covers that moment — a recording cut
/// into three shots can say the same sentence in three places — and `null` from
/// `timelineTime` means this clip does not cover it, which is not a hit.
///
/// The same map the waveform, the Marks lane and the Data lane use, which is
/// what makes a hit follow a clip that is trimmed, moved or sped up without the
/// soundtrack being read again.
export function hitRows(hit, clips) {
    const rows = [];
    for (const clip of clips) {
        if (!clip.input || clip.input.id !== hit.inputId) continue;
        const t = timelineTime(clip, hit.start);
        if (t === null || t === undefined) continue;
        rows.push({ clip, t, hit });
    }
    return rows;
}

// ── a hit becomes a window somebody can actually cut ───────────────────────

/// How much either side of a hit a pulled window carries, in seconds.
///
/// **This number is the two clocks, and it is not a comfort margin.** A
/// transcript is read from whatever soundtrack was cheapest — for a Twitch VOD
/// that is the audio-only rendition — and the video rendition it will be cut
/// from does not share its zero. Measured on one recording: +0.80 s, +2.21 s and
/// +2.57 s at three points, a *step* rather than a drift, because an ad break is
/// discontinuous in one and not the other. So a window that hugged the hit would
/// sometimes not contain it at all.
///
/// Ten seconds is comfortably past the largest offset seen and is still a small
/// file: at a stream's bitrate a twenty-second window is a few megabytes against
/// the whole recording's several gigabytes, which is the entire point of pulling
/// one. The pad is *stated* wherever a window is offered — an unexplained ten
/// seconds looks like sloppiness rather than like the measurement it is.
export const WINDOW_PAD = 10;

/// The span to pull for a hit, clamped to the recording. `pad` is `WINDOW_PAD`
/// unless a caller has a reason; there is currently none.
export function windowFor(hit, duration, pad = WINDOW_PAD) {
    const from = Math.max(0, hit.start - pad);
    let to = hit.end + pad;
    if (duration > 0) to = Math.min(to, duration);
    return { from, to: Math.max(to, from + 1) };
}

/// Every window pull, by a key of its own. `{ key, inputId, hit, from, to, path,
/// fetch, state, error }`.
///
/// Keyed by input **and window** rather than by input, because pulling two
/// moments out of one six-hour recording is the ordinary use of this: you search
/// for a word, and the three places it was said are three files.
const pulls = new Map();

const keyOf = (inputId, from) => `${inputId}@${from.toFixed(2)}`;

export function pullsOf(inputId) {
    return [...pulls.values()].filter((p) => p.inputId === inputId);
}

export function pullFor(inputId, from) {
    return pulls.get(keyOf(inputId, from)) || null;
}

/// Pull just this window of the recording to a local file.
///
/// **The point of the whole feature.** A six-hour VOD is tens of gigabytes and
/// the twenty seconds somebody actually wants is a few megabytes. The transcript
/// found the moment; this fetches only that moment. `soon` puts it in front of
/// any whole-recording copy already queued, because a window is what you are
/// waiting on and a full copy is what you started so that you could get on —
/// and `soon` jumps the queue without preempting, so nothing already running is
/// left half-written.
///
/// It is a **fetch and not a render**: a stream copy, no compositor, no encoder,
/// so it does not take the one job slot and the Render button stays live. See
/// `src/native/fetch_queue.h`.
///
/// The pad is applied *here*, by `windowFor`, because a raw hit is a segment
/// boundary and a segment boundary is not a span anybody can cut. A caller that
/// already holds a padded span — a `said` candidate off the Find stage, whose
/// own `Either side` field decided the pad — wants `pullSpan` instead, or the
/// ten seconds would be added to it twice.
export function pullWindow(input, hit, dir) {
    const duration = (input.probe && input.probe.duration) || 0;
    const { from, to } = windowFor(hit, duration);
    const pull = pullSpan(input, from, to, dir);
    // What the window was pulled *for*, carried so a row can say it. Set after
    // the fact rather than passed in, because a span is the whole of what a
    // fetch needs and the words are the whole of what a person needs.
    if (pull && !pull.hit) pull.hit = hit;
    return pull;
}

/// The same fetch, given the span rather than the words — every use of a window
/// pull, once the pad has already been decided.
///
/// **Split out of `pullWindow` when the search moved to the Find stage.** A
/// candidate there is already padded (`ui/find/nodes.js` `said`, whose pad
/// defaults to `WINDOW_PAD` and says in its own field what lowering it costs),
/// so what that stage holds is a span and not a hit. Padding it again would put
/// twenty seconds either side of a window whose card said ten, which is the
/// quiet kind of wrong: the file is right, the number on the screen is not.
///
/// Idempotent by span, which is what makes `Pull these windows` over a stack of
/// twelve hundred safe to press twice: the key is the input and the start, so a
/// second press over the same candidates asks for nothing new.
export function pullSpan(input, from, to, dir) {
    // **Which streams a copy carries is `copyRowsOf`'s and not this file's**,
    // for `ui/localcopy.js`'s reason: the Write stage's `Rewrap` answers the
    // same question, and two lists of what is copyable are the pair that comes
    // to disagree. What is dropped after it is what a fetch into Matroska will
    // not hold — a data stream, which for a Twitch VOD is its own segment
    // metadata and means nothing off Twitch.
    let n = 0;
    const rows = copyRowsOf(input.probe, 0, () => ++n, null)
                     .filter((r) => r.kind !== 'data');
    if (!rows.length) {
        return { key: '', inputId: input.id, state: 'failed',
                 error: 'there is nothing in that input that can be copied' };
    }
    from = Math.max(0, from);
    to = Math.max(to, from + 1);
    const key = keyOf(input.id, from);
    const have = pulls.get(key);
    if (have && have.state !== 'failed') return have;

    const stamp = `${Math.floor(from / 60)}m${String(Math.floor(from % 60)).padStart(2, '0')}s`;
    const pull = {
        key,
        inputId: input.id,
        hit: null,
        from,
        to,
        path: `${dir}/${slug(input.name)}-${stamp}.mkv`,
        fetch: 0,
        state: 'queued',
        error: '',
    };
    try {
        pull.fetch = bro.ffmpeg.fetch.start({
            path: pull.path,
            format: 'matroska',
            // **`ss` and `t` on the input**, which is what makes this a window
            // rather than a whole recording that is stopped early: the demuxer
            // seeks and the copy begins there, so what comes down the link is
            // the window. `to` would be equivalent; `t` is used because the
            // length is what was computed.
            inputs: [{ path: input.path, ss: from, t: to - from }],
            streams: rows,
        }, { label: `${input.name} @ ${stamp}`, soon: true });
    } catch (e) {
        pull.state = 'failed';
        pull.error = String((e && e.message) || e);
    }
    pulls.set(key, pull);
    changed('transcript');
    return pull;
}

/// Give up on a window pull, or forget a finished one.
export function dropPull(key) {
    const p = pulls.get(key);
    if (!p) return;
    if (p.fetch && (p.state === 'queued' || p.state === 'running')) {
        try { bro.ffmpeg.fetch.stop(p.fetch); } catch (e) { /* already gone */ }
    }
    pulls.delete(key);
    changed('transcript');
}

/// Take in what the fetch queue has to say about the windows. Called from
/// `tickTranscripts`' caller for the reason every poll in this application is
/// called from there: nothing calls back into JS.
///
/// One `list()` for every pull rather than a status call each — `ui/localcopy.js`
/// reads the queue the same way and for the same reason: the answer is a lock
/// and a copy either way.
export function tickPulls() {
    if (!pulls.size) return false;
    let moved = false;
    const running = new Map();
    for (const f of bro.ffmpeg.fetch.list()) running.set(f.id, f);

    for (const p of pulls.values()) {
        if (p.state === 'done' || p.state === 'failed') continue;
        const f = running.get(p.fetch);
        if (!f) {
            // Off the list is terminal: the queue forgets a fetch once it has
            // answered, so this is done unless it said otherwise.
            p.state = 'done';
            moved = true;
            continue;
        }
        const was = p.state;
        p.state = f.state || p.state;
        p.progress = f.progress || 0;
        if (f.error) { p.state = 'failed'; p.error = f.error; }
        if (p.state !== was) moved = true;
    }
    if (moved) changed('transcript');
    return moved;
}

/// A filename out of an input's name. The same shape `ui/app.js` `slugOf` makes,
/// kept here rather than imported because that one is not exported and a window
/// file wants the same treatment for the same reason: a stream's title is a
/// sentence with punctuation in it and a path is not.
function slug(name) {
    return String(name || 'window')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'window';
}
