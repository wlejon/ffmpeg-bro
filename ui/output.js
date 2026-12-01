// The output, in the program monitor — the render as one picture rather than
// one `<video>` per clip.
//
// The viewer composites by placing an element per clip inside the output
// canvas. That is free, it is exact for everything a clip does on its own, and
// there are three things it structurally cannot show, all of them things that
// are not about one clip:
//
//   - a **generated source** — a `testsrc` or a `color` feeding an `overlay` —
//     which is a node with no clip, so there is no element for it to be;
//   - a **filter over the whole canvas**, a burn-in after the composite, which
//     has no single picture to run on because the composite is the browser's;
//   - a **filter that resizes a clip's picture below the point where the clip
//     is placed**, which the render lays over the canvas at its own size rather
//     than in a rectangle — so there is nothing for the viewer to place, and it
//     says so instead of guessing. A resize on the way *in* is a rectangle, and
//     the viewer does show that one.
//
// All three are questions about what the *output* is, and the only honest answer
// to those is the output. So this points one element at
// `bro.ffmpeg.output` — the render's own `FrameSource`, made frame by frame as
// the element asks for it, with no encoder and no file on the end of it. See
// `src/native/playback_output.h`.
//
// Four rules, each of which is why this file is shaped the way it is.
//
// **The spec is `buildSpec()`'s**, taken through `previewSpec()` with the window
// moved to the playhead — the same call the A/B comparison and a node card make.
// A preview built any other way could describe a render this application would
// not perform, which is the one thing it must never do.
//
// **The playhead is the range's start, and moving it is a redefinition.** A
// filter graph pulls: it produces the frames it produces, in order, and there is
// no seeking inside one — only building one whose inputs begin where you want to
// start. The token therefore carries the range, so a moved playhead is a
// different src and a fresh source, and that is the whole of the seek.
//
// **Nothing rebuilds under a moving hand.** Re-pointing means opening every
// input the render reads and configuring libavfilter, so a scrub that did it per
// mouse-move would be unusable. Like a node preview, this waits for things to
// hold still. It is the same rule the viewer's per-clip filters follow for the
// same reason.
//
// **It is the clock and the sound while it is on**, because it is the picture on
// the screen and the mix coming out of it — which is exactly the rule
// `transport.js` already states about the topmost clip, now true of both halves.
// The clips underneath stay paused: they are the same sound by a cheaper route
// for everything except the thing this is for, and playing them as well would be
// every clip heard twice, once as itself and once through the mix.
//
// So the element is **not muted**, and that is the only line of this file the
// sound cost. What it bought is the half of a render no clip element can play: an
// `-af` chain on the whole programme, a `loudnorm`, an `amix` with a generator in
// it. What it did *not* buy is a soundtrack that stretches when the render cannot
// keep up — the sound is the authoritative half and pictures are dropped to keep
// it real time, which is argued in `playback_output.h` and is why a slow graph
// preview shows an older picture than the playhead claims.

import { previewSpec, range } from './export/spec.js';
import { transport } from './transport.js';

/// The id the render is registered under. One, because there is one program
/// monitor: a second preview would be a second render of the same edit
/// competing with this one for the same decoders.
const ID = 'edit';

/// How long the edit has to hold still before anything is rebuilt, in
/// milliseconds. The same number and the same reason as `graph/preview.js`'s:
/// dragging a slider walks through fifty values and rendering all fifty would
/// make the application unusable to save the last one.
const QUIET_MS = 350;

let stage = null;
let hooks = {};
let el = null;

/// Who wants the preview open, by name — `'user'` for the press, `'play'` for
/// the transport.
///
/// **Two reasons for one mechanism, and they must not cancel each other.** The
/// program monitor is a mode somebody turns on to look at the render; playback
/// wants the same source for a different reason, which is that it is *one*
/// source with no cut in it and therefore does not hitch where the clips do
/// (measured on a 75-clip montage: 10 slow frames in a thousand against 23).
/// Held as a set rather than a flag because the failure otherwise is silent and
/// annoying in both directions — pausing would close a preview somebody had
/// opened to study, and pressing `O` during playback would close it the moment
/// playback stopped.
const holders = new Set();
let on = false;
let reason = '';          ///< why there is no picture, when there is none
let showing = 0;          ///< where the current source's first frame sits
let want = 0;             ///< where it is supposed to sit
let dirty = false;
/// The source has to be handed over again even though the range has not changed.
///
/// A src carries the range and nothing else, so re-pointing an element at the
/// range it already holds is a no-op — and the element has *played on* from
/// where that range begins. Putting the playhead back to the start of the range
/// the render is already of (pressing play at the top of a range it has run to
/// the end of, clicking where playback began) is therefore a rebuild that looks
/// like nothing to do. `apply()` clears the src first when this is set.
let restart = false;
let since = 0;            ///< when the want last changed
let settledKey = '';      ///< the graph last put to libavfilter
let facts = null;         ///< what the render on screen turned out to be
/// What the transport last asked for, which is not the same as what the element
/// is doing. A preview is re-pointed whenever the edit changes, and an element
/// handed a new src is a *paused* element at zero — so the wanted state has to
/// be remembered and put back, or an edit made while watching would silently
/// stop the playback it was made during.
let running = false;

/// `changed()` — the button and the message are out of date.
export function initOutput(refs, h) {
    stage = refs && refs.stage;
    hooks = h || {};
}

const tell = () => { if (hooks.changed) hooks.changed(); };

export function isOn() { return on; }

/// Is the user looking at the render, as opposed to playback merely using it?
///
/// The distinction the viewer and the meter need: when playback opened this, the
/// picture on the canvas *is* the render and the clips are hidden exactly as in
/// the mode — but the mode's button is not on, because nobody pressed it.
export function isWanted() { return holders.has('user'); }

/// Is there a source open and producing, so that it can be the clock?
///
/// Separate from `isOn()` because engaging one is not instantaneous: building it
/// opens every input the render reads, which on a 75-clip edit is 1.2 s. Between
/// the two the transport goes on driving from the clips, so pressing play is
/// answered now and gets smooth a moment later rather than freezing first.
export function ready() { return on && at() !== null; }

/// Is the render *the picture* — as opposed to merely being kept warm?
///
/// **The distinction a cache forces, and leaving it out was a bug worth naming.**
/// Playback keeps a render for a while after it stops, so that stopping to look
/// at something and starting again is free (see `KEEP_MS` in ui/transport.js).
/// A kept render is `ready()` — it has an element with a duration — but nobody
/// is watching it, and while it sat there `at()` went on answering: the clips
/// stayed hidden behind a still picture of a moment nobody was at, and scrubbing
/// dragged the playhead back to wherever the render had stopped.
///
/// So: it is the picture when somebody asked for it, or when the transport is
/// running on it. `running` is exactly that second thing and is already kept.
export function isShowing() { return ready() && current() && (holders.has('user') || running); }

/// Is the source in the element the one that is currently wanted?
///
/// **A stale render is worse than no render, because it answers.** A graph
/// cannot seek, so moving the playhead means building a new source and there is
/// a gap — `QUIET_MS` and then the build itself — in which the element still
/// holds the *previous* range and `at()` still reports a position inside it.
/// Left to answer, it took the clock: scrubbing to 70 s and pressing play showed
/// the render at 20 s and then dragged the playhead there to match it.
///
/// `showing` is where the source in the element begins and `want` is where it
/// should; while they differ the render is of a moment nobody asked for, and the
/// clips are the truth until the rebuild lands.
function current() { return !dirty && Math.abs(showing - want) < 1e-6; }

/// How far the picture may be from a moment before it counts as somewhere else.
///
/// Half a frame, because what the element reports is where a picture *is* rather
/// than where one was asked for. It is the tolerance on "is the render already
/// sitting here", which is the question that decides between resuming a kept
/// render — the whole point of keeping one, see `KEEP_MS` in ui/transport.js —
/// and building another.
const AT_TOLERANCE = 0.05;

/// Is the source in the element already the render of the moment `t`?
///
/// **Not `want === t`.** `want` is where the source *begins* and the element has
/// played on from there, so a render begun at 0 and played to 5 s answers this
/// for 5 s and not for 0 — which is both halves of what the transport needs.
/// Resuming after a pause must not rebuild, and a playhead put back to where the
/// range began must, because a graph cannot be seeked back to its own start.
/// A stale source is not asked at all: it answers from a range nobody wanted.
function sittingAt(t) {
    if (!current()) return false;
    const here = at();
    return here !== null && Math.abs(here - t) <= AT_TOLERANCE;
}

/// Why the preview has no picture, or '' when it has one. Shown on the stage,
/// so it is libavfilter's own sentence where libavfilter is the one refusing.
export function why() { return reason; }

/// The timeline moment the picture is at, or null when there is no picture.
///
/// The element's own clock starts at zero — its source is a render of the range
/// beginning where the playhead was — so the moment is that plus where the range
/// begins. This is what makes the preview the master clock rather than something
/// chased.
export function at() {
    if (!on || !el || !(el.duration > 0)) return null;
    return showing + (el.currentTime || 0);
}

export function ended() { return !!(on && el && el.ended); }

/// What the render on the screen turned out to be — `{ width, height, fps,
/// start, length, graph }` — or null when there is none.
///
/// `graph` is which of the renderer's two paths this preview is of, and it is
/// the one fact here that is not simply a copy of the spec: the rule that
/// decides it lives in `runExport`, and `bro.ffmpeg.output.settle` is where it
/// is answered. It matters because the two are different things to look at —
/// they agree to 43 dB and one of them is libavfilter — and because it is the
/// whole claim this feature makes about itself.
export function currentFacts() { return facts; }

/// How loud the render on the screen is, right now — `{ running, heard, rate,
/// channels }` per `bro.ffmpeg.output.levels`, or null when the preview is off.
///
/// **Here rather than in the meter, because the id is this file's.** There is one
/// program monitor and one render registered under one id; a meter that spelled
/// that id itself would be a second place that knew it. What the meter is entitled
/// to is "how loud is the thing on the screen", and this is that question asked of
/// the only thing that knows which render it is.
///
/// **Reading clears it**, so there is exactly one caller — `ui/monitor.js`, once a
/// frame. A second would halve this one's window and draw a meter that disagreed
/// with it.
export function levels() {
    if (!on) return null;
    try { return bro.ffmpeg.output.levels(ID); } catch (e) { return null; }
}

// ── turning it on ──────────────────────────────────────────────────────────

/// Show the render instead of the clips, or stop.
///
/// Returns true when the mode changed, which is the caller's cue to re-place
/// everything: the clips have to be hidden and the preview sized to the canvas,
/// and both of those are the viewer's business rather than this file's.
export function setOn(value, t, who = 'user') {
    // **Turning it off by hand turns it off, whoever else was holding it.** The
    // press means "stop showing me the render", and a preview that stayed up
    // because playback happened to have one cached would be a button that did
    // not do what it says. Playback simply carries on from the clips and asks
    // again the next time it is started.
    if (!value && who === 'user') holders.clear();
    else if (value) holders.add(who);
    else holders.delete(who);
    const next = holders.size > 0;
    if (next !== on) {
        on = next;
        reason = '';
        if (!on) {
            running = false;
            drop();
            tell();
            return true;
        }
        // **Marked, not built, and `since = 0` is what says "there is nothing to
        // wait for".** `chase()` builds it on the very next frame rather than
        // after the quiet period, so this is still a press being answered rather
        // than a gesture being settled — but it is not built *inside the press*,
        // because building opens every input the render reads and that is 1.2 s
        // on a 75-clip edit. Playback engages this itself now, and a play button
        // that did not come back for over a second would be worse than the
        // stutter it is curing.
        pointAt(t, false);
        tell();
        return true;
    }
    // **"Engage at `t`" means that whether or not this is the press that turned
    // it on, and silently ignoring it was the seek-during-playback bug.** The
    // holder set being unchanged says nothing about where the render is: playback
    // keeps its claim across a pause, so the scrub in the middle of a
    // press-pause-seek-release-play gesture left a render of the moment playback
    // had *stopped* at, and returning here without re-pointing it meant the
    // resume below started that one. What came back was the old picture and the
    // old sound, over a playhead somebody had just moved.
    if (value) pointAt(t, false);
    return false;
}

/// The playhead moved. Recorded rather than acted on — see the note at the top
/// about a moving hand.
export function moveTo(t) {
    if (!on) return;
    pointAt(t, true);
}

/// Point the source at `t`. The one place `want` moves.
///
/// `settle` is true for a hand that is still moving — a scrub re-points per
/// pixel and rebuilding per pixel is unusable, so those wait `QUIET_MS`. A press
/// has nothing to settle and is built on the next frame.
function pointAt(t, settle) {
    const target = Math.max(0, Number(t) || 0);
    if (dirty && Math.abs(target - want) < 1e-6) {
        // Already on its way here. A press may bring the rebuild forward but a
        // moving hand may not push it back, or a value arriving every frame
        // would be a rebuild that never happens.
        if (!settle) since = 0;
        return;
    }
    if (sittingAt(target)) return;
    // The same range and still a rebuild — see `restart`.
    if (Math.abs(target - want) < 1e-6) restart = true;
    want = target;
    dirty = true;
    since = settle ? Date.now() : 0;
}

/// The edit changed under the preview: whatever is on the screen is of a render
/// that no longer exists. Re-pointed from wherever the picture had got to, so
/// that an edit made while watching does not throw the playhead back to where
/// the last one started.
export function invalidate() {
    if (!on) return;
    const here = at();
    if (here !== null) want = here;
    dirty = true;
    since = Date.now();
}

// ── the element ────────────────────────────────────────────────────────────

function element() {
    if (el) return el;
    el = document.createElement('video');
    el.className = 'outframe';
    // Ahead of every clip's window. The clips are hidden while this is on, but
    // they are hidden by the viewer and this must be in front of them even for
    // the frame between the two happening.
    el.style.zIndex = '900';
    // Built hidden. It is in front of every clip, so a source that is not open
    // yet — or is open at a moment nobody asked for — would be a blank or a
    // stale picture over the one thing that *is* current, which is the clips.
    // `reveal()` is what puts it on the screen, and only ever while `isShowing()`.
    el.style.display = 'none';
    stage.appendChild(el);
    // Sized on the way in as well as on every resize. An element built by a
    // rebuild rather than by the press — the first spec having had nothing to
    // render — would otherwise be a picture with no box until the window
    // happened to change size.
    place();
    return el;
}

function drop() {
    if (!el) return;
    // Stopping first releases the source, which is a render holding every input
    // it reads open; dropping the element alone would leave it running until the
    // next collection.
    try { el.pause(); el.src = ''; } catch (e) { /* already gone */ }
    stage.removeChild(el);
    el = null;
    seen = false;
    restart = false;
    try { bro.ffmpeg.output.forget(ID); } catch (e) { /* never defined */ }
    settledKey = '';
    facts = null;
}

/// Whether the element is currently on the screen. Remembered so that the frame
/// loop writes the style only when the answer changes.
let seen = false;

/// Put the element on the canvas, or take it off — `isShowing()` and nothing
/// else.
///
/// **The element is `z-index: 900`, in front of every clip**, and the clips are
/// hidden by the viewer on exactly the same answer (`syncOutputPicture` in
/// ui/app.js). Left up while the render is stale, it is a picture of a moment
/// nobody asked for covering the one that is: seeking during playback showed the
/// clicked frame for an instant and then snapped back to where playback had
/// been, because the rebuild takes the quiet period plus an open of every input
/// and the old element went on playing over the clips for all of it. Being *seen*
/// and being *heard* are two switches and both are needed — `play()` below holds
/// the other one — since sound does not come out of the layout.
function reveal() {
    if (!el) { seen = false; return; }
    const show = isShowing();
    if (show === seen) return;
    seen = show;
    el.style.display = show ? 'block' : 'none';
}

/// Size the preview to the output canvas.
///
/// It *is* the canvas — the whole picture, at the size the render makes it — so
/// unlike a clip there is no placement to work out and no argument to take: the
/// stage is the canvas, and asking it is one fact rather than two that have to
/// agree.
export function place() {
    if (!el || !stage) return;
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.width = `${stage.clientWidth}px`;
    el.style.height = `${stage.clientHeight}px`;
}

// ── transport ──────────────────────────────────────────────────────────────

/// Run the render, or stop it. `running` is remembered because an element handed
/// a new src is a paused one — see `chase()`.
///
/// **A source that is not the one wanted is never started.** The element carries
/// the render's own soundtrack, so resuming a stale one is the old sound played
/// over a playhead that has moved — the audible half of the same failure
/// `reveal()` describes, and the one that survives being hidden. `chase()` starts
/// it the frame the rebuild lands instead.
export function play(yes) {
    running = !!yes && on;
    if (!on || !el) return;
    try { if (running && current()) el.play(); else el.pause(); } catch (e) { /* not open yet */ }
    reveal();
}

/// One frame of the render. `stepFrame` moves by decoded pictures, which for
/// this source is exactly one canvas — so unlike a file there is no averaged
/// frame rate to miss a boundary by.
///
/// Backwards is a rebuild and not a step: the source only goes forward, so a
/// step back is a preview of the moment before this one, which is a new range.
export function step(dir) {
    if (!on || !el) return false;
    if (dir > 0) return !!(el.stepFrame && el.stepFrame(1));
    const here = at();
    if (here === null) return false;
    const fps = facts && facts.fps > 0 ? facts.fps : 25;
    want = Math.max(0, here - 1 / fps);
    dirty = true;
    since = 0;      // a key press is not a gesture; there is nothing to settle
    return true;
}

// ── every frame ────────────────────────────────────────────────────────────

/// Keep the preview running, and rebuild it once the edit has held still.
/// Called once a frame.
export function chase() {
    if (!on) return;

    // **Keep asking.** `play()` in the turn a src was set is asked of a source
    // that is not open yet and is simply dropped — the same thing the A/B
    // comparison has to do, and the reason `running` is remembered rather than
    // issued once. Every re-point is that turn again: an edit made while
    // watching would otherwise stop the playback it was made during.
    //
    // Not an ended one. This source runs out where its range does, and asking a
    // finished element to play starts it again from the top — a preview that
    // looped instead of stopping, which is a decision the transport makes and
    // not this file.
    // Not a stale one either, which is the frame-by-frame half of the rule
    // `play()` states: between a moved playhead and the rebuild landing, the
    // element still holds the previous range and starting it would be the old
    // sound under the new position.
    if (running && el && el.paused && !el.ended && el.duration > 0 && current()) {
        try { el.play(); } catch (e) { /* still not open */ }
    }

    if (dirty && !(since && Date.now() - since < QUIET_MS)) apply();

    // Last, and on every frame: what makes the element the picture is
    // `isShowing()`, which moves when the source finishes opening as much as when
    // it is re-pointed.
    reveal();
}

/// The spec for a render starting here, or null when there is nothing to render.
///
/// `passes: null` because a preview is not two walks of anything and versions
/// are a second *output* — both are answers about writing files, and there is no
/// file here. Building them would cost a whole second derivation of the edit per
/// version for a field this path never reads.
function specFrom(t) {
    const r = range();
    const start = Math.max(r.start, Math.min(t, Math.max(r.start, r.end - 1e-3)));
    if (!(r.end > start)) return null;
    return previewSpec({ start, end: r.end, passes: null });
}

function apply() {
    dirty = false;
    // Taken here rather than read below, so that every way out of this function
    // clears it: a src dropped for a spec that will not render is an element
    // that has to be re-pointed anyway.
    const again = restart;
    restart = false;
    const spec = specFrom(want);
    if (!spec) {
        reason = 'there is nothing in the range to render';
        facts = null;
        if (el) { try { el.pause(); el.src = ''; } catch (e) {} }
        tell();
        return;
    }

    // **Settled only when the graph changed.** Building the source opens every
    // input the render reads and configures libavfilter, and doing it here as
    // well as when the element opens would be doing it twice — worth paying for
    // a graph, whose refusal is a sentence somebody needs to read, and worth
    // nothing at all for the compositor, which cannot fail to build.
    const graph = String(spec.filterGraph || '');
    const key = graph && JSON.stringify([graph, spec.inputs, spec.width, spec.height]);
    if (key && key !== settledKey) {
        try {
            facts = bro.ffmpeg.output.settle(spec);
            settledKey = key;
        } catch (e) {
            settledKey = '';
            facts = null;
            reason = String((e && e.message) || e);
            if (el) { try { el.pause(); el.src = ''; } catch (err) {} }
            tell();
            return;
        }
    } else if (!graph) {
        // The compositor cannot fail to build, so there is nothing to ask: what
        // it produces is what the spec says, and saying so here rather than
        // opening every input to be told the same thing is the whole reason
        // settling is a separate call.
        settledKey = '';
        facts = { width: spec.width, height: spec.height, fps: spec.fps,
                  start: spec.start, length: Math.max(0, spec.end - spec.start),
                  graph: false };
    }
    reason = '';
    // The range is this preview's and not the settled graph's: a graph settled
    // once stands for every position of the playhead, which is exactly what
    // makes settling worth skipping.
    if (facts) { facts.start = spec.start; facts.length = Math.max(0, spec.end - spec.start); }

    const src = bro.ffmpeg.output.define(ID, spec);
    const v = element();
    showing = spec.start;
    // The attribute, not `v.src`: the property is the URL the path resolves
    // to (bro://app/@out/...), never equal to the path itself.
    if (v.getAttribute('src') !== src || again) {
        try { v.pause(); } catch (e) {}
        // **The same string is still a new source when `restart` says so.** A
        // token carries the range, so re-asking for the range the element already
        // holds writes the src it already has and opens nothing — while the
        // element sits wherever it played on to. The `define` above bumped the
        // definition and `attachOutput` keys a run by it, so clearing the src
        // first is all that is needed to make the element open the new run.
        if (v.getAttribute('src') === src) { try { v.src = ''; } catch (e) {} }
        v.src = src;
        // Apply transport audio settings. Said on every re-point rather than once,
        // because an element handed a new src is a fresh one in every respect.
        applyAudio();
    }
    // The element that has just been handed a source is not on the screen until
    // it is open and current, which is `reveal()`'s answer and not this one's.
    reveal();
    tell();
}

export function applyAudio() {
    if (!el) return;
    el.muted = transport.muted;
    el.volume = transport.volume;
    el.playbackRate = transport.rate;
}
