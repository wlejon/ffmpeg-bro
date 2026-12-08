// The decision to copy a stream rather than encode it.
//
// A copied stream is the bytes that were already there: no decode, no filter,
// no scale, no encoder. That is what makes a rewrap instant and a cut lossless,
// and it is also what makes it the one row on the Write stage that **conflicts
// with the edit**. A crop, a filter, a canvas of a different size, a second clip
// — none of them reach a stream that is not decoded, so each has to be refused
// where the decision is taken rather than discovered in the file afterwards.
//
// Two things live here because three places need them and a second copy of
// either would be a second answer:
//
//   - **What `copy:0:1` means**, written and read in one place. It is `-map 0:1`
//     and nothing else: an input index and a stream index in it.
//   - **Where the keyframes are.** A copy can only begin at one, so the
//     in-point has to be snapped to a keyframe or the difference has to be said
//     out loud. The list comes from `bro.ffmpeg.keyframes`, which asks the
//     demuxer's own index, and it is cached per input and stream because the
//     stream list is rebuilt on every keystroke in a language field.

import { inputs, asInput } from '../inputs.js';
import { project, clipById, speedOf, sourceSpan } from '../project.js';

/// `copy:0:1` → `{ input: 0, stream: 1 }`, or null for a composed source.
export function parseCopy(source) {
    const m = /^copy:(\d+):(\d+)$/.exec(String(source || ''));
    if (!m) return null;
    return { input: Number(m[1]), stream: Number(m[2]) };
}

export function isCopy(row) {
    return !!parseCopy(row && row.source);
}

export const copySource = (input, stream) => `copy:${input}:${stream}`;

/// Every input stream a row of this kind could be fed from, in `-map` order.
///
/// Read out of the probe rather than out of a list here, so an input this build
/// cannot decode is still offered — a copy does not decode, which is exactly
/// the case where copying is the only thing that will work at all.
export function copyChoices(kind) {
    const out = [];
    inputs.forEach((input, i) => {
        const probe = input.probe;
        if (!probe) return;
        for (const s of probe.streams) {
            if (s.kind !== kind) continue;
            out.push({
                input: i,
                stream: s.index,
                id: copySource(i, s.index),
                // **A data stream is named by its fourcc, not by its codec.**
                // Telemetry, timecode and timed metadata all probe as
                // `bin_data`, so a file carrying two of them would offer the
                // same entry twice and there would be no way to say which was
                // meant. The tag is what the reading application looks for and
                // it is what this offers.
                label: `${input.name} · ${s.index}: ` +
                       (s.kind === 'data' ? (s.tag || s.codec) : s.codec) +
                       (s.kind === 'video' && s.width
                            ? ` ${s.width}×${s.height}`
                            : s.kind === 'audio' && s.channels
                                ? ` ${s.channels}ch` : ''),
            });
        }
    });
    return out;
}

/// What `probe()` said about the stream a row copies, or null.
export function copiedStream(row) {
    const at = parseCopy(row && row.source);
    if (!at) return null;
    const input = inputs[at.input];
    if (!input || !input.probe) return null;
    return input.probe.streams.find((s) => s.index === at.stream) || null;
}

export function copiedInput(row) {
    const at = parseCopy(row && row.source);
    return at ? inputs[at.input] || null : null;
}

// ── The span the timeline already describes ────────────────────────────────
//
// A copied stream is one input's packets over a span, on the input's own clock.
// A clip's in-point is a moment picked out of that same clock — `-ss` before an
// `-i` rewrites where the input's zero is, and *then* a clip is cut out of what
// is left — so the two numbers are directly comparable and there is no
// arithmetic here beyond an addition. That was worth checking rather than
// assuming: a half-second of drift between them would be an invisible wrong
// cut, and `inputSeekTarget` in `ffmpeg_input.h` is the one place the input's
// window is applied to both.
//
// **What is offered is a link, and the link is visible and breakable.** For a
// while it was a press that left two ordinary numbers behind, on the argument
// that a binding would be a second source of truth for `copyFrom` and a hidden
// mode to be in or out of. Half of that argument was right and is kept: `copyFrom`
// and `copyTo` are still the only things the renderer, the command bar and the
// warnings read, and a bound row's numbers are *written* rather than derived at
// the far end — see `syncFollowing`. So there is no second source of truth and
// nothing downstream has to learn that a row can be bound.
//
// The other half was about invisibility, and that is what is answered rather than
// given up. A bound row says which clip it follows and offers to stop; stopping
// leaves the two numbers exactly where they were, because breaking a link is not
// undoing a trim; and a clip that has gone breaks the link and **says so**, since
// a row quietly naming an id nothing answers to is precisely the hidden mode the
// objection was about.
//
// The link is a clip **id**, which is the name a document's clip list and the
// graph's anchors are already written against — so it survives the round trip
// through a `.fbro` for the same reason an anchor does, and it survives an undo
// because `open()` puts the same ids back. What it does not survive is arriving in
// the *next* edit out of `localStorage`, where clip 7 is a different shot: the
// stored blob has no clips beside it at boot, so every link is dropped on the way
// in. That repair is `normalizeStreams()`, beside the one that turns a copy of an
// input that has gone back into the composite.

/// The span the timeline cuts out of one input, in that input's own seconds.
///
/// `{ span, reason }` and never a bare null, because *why not* is the useful
/// half: "select which of these three clips" is a thing somebody can act on and
/// a missing button is not.
///
/// Which clip, when there are several: the selected one. There is no honest
/// alternative — the first by time is a guess, and the union of them is not a
/// span a copy can take, since a copy is one continuous run of packets and two
/// clips of one input are exactly the case where it is not.
export function timelineSpan(inputIndex) {
    const input = inputs[inputIndex];
    if (!input) return { span: null, reason: '' };
    const cut = project.clips.filter((c) => c.input === input);
    if (!cut.length)
        return { span: null, reason: 'nothing on the timeline is cut from this input' };

    let clip = cut.length === 1 ? cut[0] : null;
    if (!clip) {
        const picked = project.selection.filter((c) => c.input === input);
        if (picked.length === 1) clip = picked[0];
    }
    if (!clip)
        return { span: null,
                 reason: `${cut.length} clips are cut from this input — select the one to ` +
                         'follow, because a copy is one continuous run of packets and not ' +
                         'the two of them joined' };
    // **A copy cannot be sped up**, and this is where that has to be said rather
    // than where the packets are written: a copy hands libavformat the packets the
    // demuxer read, so what comes out plays at the file's own rate whatever the
    // composited picture is doing. The *span* would still be right — the clip does
    // cover those seconds of the file — and a stream that covered the right seconds
    // at the wrong rate is worse than no offer, because it would drift against the
    // picture it was chosen to accompany. Encode it instead and the speed is
    // performed.
    if (speedOf(clip) !== 1)
        return { span: null,
                 reason: `this clip plays at ${+speedOf(clip).toFixed(3)}× and a copy is ` +
                         'the packets as they were read — there is nothing a copy can do to ' +
                         'a packet’s timing, so it would run against the picture. ' +
                         'Encode this stream instead' };

    const { from, to } = clipSpan(clip);
    // A clip nobody has trimmed describes the whole input. Worth saying on the
    // row, and no longer a reason not to offer the link: two numbers meaning what
    // "all of it" already meant were nothing, but a *link* set before the trim is
    // exactly the case the link is for.
    const whole = from < 0.001 && (!clip.media || to >= clip.media - 0.001);
    return { span: { from, to, clip, whole }, reason: '' };
}

/// What one clip takes out of its input, in that input's own seconds.
///
/// One home, because three things ask: the offer on the row, the `Cut` shortcut,
/// and the sync that keeps a bound row up to date. Two of those computing it
/// themselves is how a followed row comes to disagree with the button that offered
/// to follow. There is no arithmetic in it beyond an addition — see the note above
/// on why the two clocks are directly comparable.
///
/// The span is the **source span** and not the length, which for a clip at its own
/// speed are the same number and for any other clip are not. `timelineSpan` refuses
/// to offer a link on one of those at all — a copy plays at the file's rate — so
/// this is only reached for a sped-up clip by a caller that already had one, and it
/// answers the honest thing about which seconds of the file the clip covers.
export function clipSpan(clip) {
    const from = Math.max(0, clip.inPoint);
    return { from, to: from + sourceSpan(clip) };
}

// ── the link ────────────────────────────────────────────────────────────────

// Which rows stopped following because the clip went away.
//
// **Held here rather than on the row**, because it is a notice about something
// that happened and not part of what will be written: a field on the row would
// travel into the document and into `localStorage` and have to be stripped out of
// both. And said on the row rather than only in a flash, because the act that
// breaks a link is usually a *deletion* — which says "Removed landscape.mp4"
// itself, a fifth of a second later, over the top of anything the channel said
// first. A sentence that can be shouted over is not a sentence.
const broken = new Set();

/// Did this row stop following a clip that has gone?
export function brokeFollowing(row) { return broken.has(row); }

/// The clip a row follows, or null.
///
/// Null for a row with no link, for one whose clip has been deleted, and for one
/// that has since been re-pointed at another input — the last because a row
/// copying input 1 while following a clip of input 0 is not following anything
/// anybody asked for, and it would write that clip's span onto a different file's
/// clock.
export function followedClip(row) {
    const clip = row && row.followClip ? clipById(row.followClip) : null;
    if (!clip) return null;
    const at = parseCopy(row.source);
    return at && inputs[at.input] === clip.input ? clip : null;
}

/// Start following one. Writes the span as well as the link, so the row means
/// what it says before anything has moved.
export function follow(row, clip) {
    if (!row || !clip) return false;
    broken.delete(row);
    row.followClip = clip.id;
    const sp = clipSpan(clip);
    const shift = clockShift(row, sp.from);
    row.copyFrom = Math.max(0, sp.from - shift);
    row.copyTo = Math.max(0, sp.to - shift);
    return true;
}

/// A clip's span is on the input's clock, which counts from the container's
/// start; a copied video row's numbers are on its stream's, which counts from
/// the stream's first packet (`streamZero`, export_copy.h). This is the gap —
/// zero in most files, 34 ms in some recordings and a tenth of a second in a
/// TS — and without it a followed row snapped to a keyframe came back reading
/// a tenth of a second past it and offering the snap again. Audio rows keep
/// zero: they never ask where keyframes are, and asking costs a scan. `at` is
/// the time being moved between clocks: zero is the start on every clock, and
/// is answered without asking the file anything — a whole-file copy reads
/// nothing to be written, which a URL input's two-minute scan made a rule.
export function clockShift(row, at) {
    if (!(Number(at) > 0)) return 0;
    const stream = copiedStream(row);
    if (!stream || stream.kind !== 'video') return 0;
    const list = keyframesFor(row);
    return (list && Number(list.offset)) || 0;
}

/// Stop following one, **leaving the numbers exactly where they are.**
///
/// The alternative — putting the row back to the whole file, or to whatever it
/// said before the link was made — would make breaking a link an undo of the trim
/// it took across, which is two acts wearing one button. What a broken link leaves
/// is the ordinary pair of numbers the press used to leave, which is where this
/// started.
export function unfollow(row) {
    if (!row) return false;
    // Cleared here too: pressing `Stop following` on a row that had already lost
    // its clip is somebody acknowledging the notice, and one that stayed on the
    // screen afterwards would be a notice about a link that no longer exists in
    // either direction.
    broken.delete(row);
    if (!row.followClip) return false;
    delete row.followClip;
    return true;
}

/// Bring every bound row up to date with the edit, and report the links that
/// broke.
///
/// **This is where the binding happens, and it is why there is no second source of
/// truth.** A trim, a move, a ripple, an undo and an opened document all arrive
/// here through the model's own change channel; what they do is write `copyFrom`
/// and `copyTo`, which are the same two numbers a person typing in the fields
/// writes. The renderer, `command.js` and `warnings()` are unchanged and cannot
/// tell a followed row from a typed one.
///
/// A clip that has gone, or a row re-pointed at another input, **breaks the
/// link** — with the numbers left where they were — and the reason comes back for
/// the caller to say out loud. Kept silent it would be the invisible mode this was
/// written against; repaired by re-following something else it would be this
/// application choosing a shot on somebody's behalf.
///
/// Returns `{ moved, broke }`: how many rows' numbers changed, and a sentence per
/// link that broke. `moved` is counted rather than assumed so that a caller on the
/// change channel can redraw only when something actually moved — this runs on
/// every mouse position of every drag.
export function syncFollowing(rows) {
    let moved = 0;
    const broke = [];
    const list = rows || [];
    // The notices belong to rows that are still in the list. A stream list that
    // has been replaced wholesale — by a rewrap, by an opened document — takes its
    // notices with it, and this is what stops the set growing for the life of the
    // process.
    for (const row of Array.from(broken)) if (list.indexOf(row) < 0) broken.delete(row);
    for (const row of list) {
        if (!row || !row.followClip) continue;
        const clip = followedClip(row);
        if (!clip) {
            const kind = String(row.kind || 'copied');
            unfollow(row);
            broken.add(row);
            broke.push({ row, why: `the clip the ${kind} row was following has gone — ` +
                                   `its span stays where it is` });
            continue;
        }
        const sp = clipSpan(clip);
        const shift = clockShift(row, sp.from);
        const from = Math.max(0, sp.from - shift), to = Math.max(0, sp.to - shift);
        if (Math.abs((Number(row.copyFrom) || 0) - from) < 1e-6 &&
            Math.abs((Number(row.copyTo) || 0) - to) < 1e-6) continue;
        row.copyFrom = from;
        row.copyTo = to;
        moved++;
    }
    return { moved, broke };
}

// ── Where a copy can start ─────────────────────────────────────────────────
//
// Cached against the input's opening key and the stream, so a re-probe with a
// different demuxer answers again and a redraw does not. The answer carries
// `how` and `complete` from the native side: an index is exact and instant, a
// scan costs the window, and a list that was cut short must not be snapped to
// its last entry as though that were the end of the file.
//
// **Cheap is not free and the cache does not make the first call cheap.** This
// is a synchronous read of a file on the drawing thread, and for an input that
// is a URL it is a download: a Twitch VOD's video row measured **158 seconds**
// here with the window frozen, which is what put a deadline on the native walk
// and what makes it worth asking, at every call site, whether the answer is
// going to be looked at. Two of them turned out not to look — an audio row that
// asked and then said every packet stands on its own, and a warning about an
// in-point of zero, which is a copy that starts where it starts.

const cache = new Map();

export function keyframesFor(row) {
    const at = parseCopy(row && row.source);
    if (!at) return null;
    return keyframesOfInput(inputs[at.input], at.stream);
}

/// The keyframes of one stream of one input, from the same cache — `-1` for the
/// picture the renderer decodes, which is what the Compose timeline marks.
export function keyframesOfInput(input, stream = -1) {
    if (!input || !input.path) return null;
    const key = `${input.key}#${stream}`;
    if (!cache.has(key)) {
        try {
            const opts = listMax > 0 ? { stream, max: listMax } : { stream };
            cache.set(key, bro.ffmpeg.keyframes(asInput(input), opts));
        } catch (e) {
            cache.set(key, null);
        }
    }
    return cache.get(key);
}

let listMax = 0;

/// Cut every whole-file list at `n` entries (0: the native default), and forget
/// what was read. For a test: a list that stops short is what a long index-less
/// file gives, and a ten-second fixture gives one only when told to.
export function setKeyframeListMax(n) {
    listMax = Math.max(0, n | 0);
    cache.clear();
    windows.clear();
}

/// Seconds of the stream one window scan covers (`keyframesInWindow`).
export const KEYFRAME_WINDOW = 30;

const windows = new Map();

/// The keyframes in window `i` of a stream — `[i, i + 1) × KEYFRAME_WINDOW`
/// seconds on the stream's own clock, as `keyframesOfInput`'s times are — read
/// once and kept.
///
/// **For the part of a long file the whole-file list never reached.** A
/// recording with no index is scanned, and the scan stops at its deadline: half
/// a second of an index-less MPEG-TS is its first few minutes, so ticks stopped
/// there however far the timeline was zoomed into the hour after. The scan
/// seeks to its `from`, so a window an hour in costs that window's read and not
/// the hour before it; the timeline asks for the windows it is showing when it
/// is zoomed in far enough for ticks to mean anything (ui/keyframes.js).
export function keyframesInWindow(input, stream, i) {
    if (!input || !input.path || i < 0) return [];
    const key = `${input.key}#${stream}`;
    let m = windows.get(key);
    if (!m) windows.set(key, m = new Map());
    if (!m.has(i)) {
        let times = [];
        try {
            const r = bro.ffmpeg.keyframes(asInput(input), {
                stream, from: i * KEYFRAME_WINDOW, to: (i + 1) * KEYFRAME_WINDOW });
            times = (r && r.times) ? Array.from(r.times) : [];
        } catch (e) { times = []; }
        m.set(i, times);
    }
    return m.get(i);
}

/// The keyframe a copy starting at `t` would actually begin on.
///
/// At or *before*, never after: the seek is backward, because landing after
/// would drop frames the copy was asked for. Null when nothing is known, which
/// is a different answer from zero and must stay one.
///
/// **A moment past the end of an incomplete list is one of the things nothing is
/// known about**, and it used to answer with the last entry read. That was
/// harmless while a list was cut short only by `max` at four thousand entries;
/// it stopped being harmless the moment a scan could also be cut short by its
/// deadline (`keyframesOf` in export_copy.h), because half a second of a remote
/// stream is the first minute of a six-hour recording and an in-point an hour in
/// would have been told, confidently, that its copy begins fifty-nine minutes
/// early. `complete` is the field that says the list stops before the file does,
/// and this is the one reader for whom that distinction decides an answer.
export function keyframeAtOrBefore(list, t) {
    if (!list || !list.times || !list.times.length) return null;
    if (!list.complete && t > list.times[list.times.length - 1] + 1e-6) return null;
    let best = null;
    for (const k of list.times) {
        if (k <= t + 1e-6) best = k;
        else break;
    }
    return best;
}

/// What the in-point costs, as a sentence, or '' when it costs nothing.
///
/// **This is the whole reason the keyframes are on screen.** A copy that begins
/// a second and a half before the cut somebody made is not a bug in the render,
/// it is what a copy is — and the only unacceptable version is the one where
/// nobody was told.
export function inPointNote(row) {
    const list = keyframesFor(row);
    if (!list) return '';
    const stream = copiedStream(row);
    if (stream && stream.kind === 'audio')
        return 'every packet of a sound stream is a keyframe, so a copy starts exactly here';
    const want = Number(row.copyFrom) || 0;
    const land = keyframeAtOrBefore(list, want);
    // **The one answer that is worse than this one is a confident wrong one.**
    // A list that stopped before the in-point knows nothing about where the copy
    // begins, and saying so is the whole of what `complete` is for; the
    // alternative — the last keyframe that happened to be read — is a number
    // that looks exactly like the right one. See `keyframeAtOrBefore`.
    //
    // The condition is *past the end of what was read* and not merely "no
    // answer, and the list was cut short": a truncated list whose first entry is
    // after an in-point of zero has not run out of anything, and this sentence
    // over that row would be an alarm about a reading that reached the moment in
    // question perfectly well.
    const read = list.times.length ? list.times[list.times.length - 1] : 0;
    if (land === null && !list.complete && list.times.length && want > read + 1e-6)
        return `where the keyframes are was read as far as ${read.toFixed(2)} s and ` +
               `stopped there, so where a copy from ${want.toFixed(2)} s would actually ` +
               'begin is not known — it will be at or before that moment and no more can ' +
               'be said';
    if (land === null) return '';
    const slip = want - land;
    if (slip < 0.001)
        return `${want.toFixed(2)} s is a keyframe, so the copy starts exactly there`;
    return `the nearest keyframe at or before ${want.toFixed(2)} s is ${land.toFixed(2)} s — ` +
           `a copy can only start on one, so ${slip.toFixed(2)} s more than you asked for ` +
           'will be at the front of the file';
}

/// Turn the whole output into a copy of one input — the rewrap.
///
/// **A shortcut has to leave the stream list saying what it did.** This is not
/// a mode and there is no hidden flag: it writes ordinary rows with ordinary
/// `copy:` sources, and everything about them can be read, changed and undone on
/// the rows themselves afterwards. That is the same rule the Report drawer's
/// measurement shortcuts follow — the node they add is an ordinary node.
///
/// **Cues are carried too, and it is a copy that carries them.** A rewrap that
/// silently left the subtitle track behind was handing back a file that is not
/// the one it was asked for — the worst outcome this stage has, because it
/// *succeeds*. Written as `copy:` like everything else here rather than as the
/// `decode:` a fresh subtitle row would default to: a rewrap deliberately leaves
/// the container alone, so the honest first answer is the packets that are
/// already there, and a container that will not hold that codec is refused by
/// name with the row still on the screen to be flipped to `convert`.
///
/// **And so is a data track**, on the same argument and with more force: a
/// GoPro's telemetry is the one stream in the file nothing can reconstruct, and
/// a rewrap is exactly the operation somebody performs expecting to lose
/// nothing. It has no `convert` to be flipped to — there is nothing to decode
/// it into — so a container that will not hold it leaves a row to be deleted
/// rather than changed, which is the honest pair of choices.
///
/// `span` is the in/out point every row is cut at — `timelineSpan()`'s answer,
/// or null for the whole file. That is the difference between `Rewrap` and
/// `Cut`: the same rows over the same streams, with the edit's own numbers on
/// them or without.
///
/// A span that came off a clip brings the **link to that clip** with it, so `Cut`
/// is a cut that goes on being the cut somebody made rather than a photograph of
/// one. Each row says so and each can be unhooked on its own — the shortcut still
/// writes ordinary rows, and a link on one is as ordinary and as visible as its
/// `copy:` source is.
///
/// **Every row gets the same span, and that is a claim rather than a
/// convenience.** A file's streams share one clock, so a picture cut at 4 s and
/// a soundtrack cut at 4.2 s is a rewrap that drifts; the renderer takes one
/// zero per *input* for the same reason, which is what keeps A/V sync through a
/// copy at all. The keyframe each stream actually lands on still differs, and
/// that is the cost the strip on the row exists to show.
export function rewrapRows(inputIndex, newId, span) {
    const input = inputs[inputIndex];
    if (!input || !input.probe) return [];
    return copyRowsOf(input.probe, inputIndex, newId, span);
}

/// The same rows, out of a probe that is not an input's.
///
/// **One home for "which streams of a file become copy rows".** `ui/localcopy.js`
/// pulls a *rendition* — a URL that is not on the input list and never will be,
/// since it is a signed link to the other half of one recording — so it has a
/// probe and no index to look one up by, and it was building the rows itself.
/// Two lists of which kinds are copyable is exactly the pair that comes to
/// disagree the day a fifth kind exists.
///
/// `inputIndex` is which `-i` the rows point at, which for a fetch of a single
/// rendition is 0 and for a rewrap is the input's place on the list.
export function copyRowsOf(probe, inputIndex, newId, span) {
    const rows = [];
    for (const s of (probe && probe.streams) || []) {
        if (s.kind !== 'video' && s.kind !== 'audio' && s.kind !== 'subtitle' &&
            s.kind !== 'data') continue;
        const row = {
            id: newId(),
            kind: s.kind,
            source: copySource(inputIndex, s.index),
            metadata: {},
            bsf: [],
            copyFrom: span ? span.from : 0,
            copyTo: span ? span.to : 0,
        };
        // Through `follow`, so a followed row is on its stream's clock from the
        // start rather than from the next edit (`clockShift`).
        if (span && span.clip) follow(row, span.clip);
        rows.push(row);
    }
    return rows;
}

/// The muxer this input's own container corresponds to, or ''.
///
/// A demuxer's name is the comma-separated list of formats it reads
/// (`mov,mp4,m4a,3gp,3g2,mj2`) and a muxer's is one name, so the first entry
/// that is also a muxer is the honest answer rather than the whole string.
/// Used to say when a rewrap is not changing the container at all, which is a
/// rewrap that does nothing.
export function containerOf(inputIndex) {
    const input = inputs[inputIndex];
    const name = input && input.probe ? input.probe.format.name : '';
    for (const part of String(name || '').split(',')) {
        if ((bro.ffmpeg.muxers || []).some((m) => m.name === part)) return part;
    }
    return '';
}
