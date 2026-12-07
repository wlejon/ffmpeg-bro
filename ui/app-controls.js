// Clip & generator editing actions, transport controls, slider dragging, viewer
// pan/zoom/crop, keyboard shortcuts, drag-and-drop, frame loop (`frame`),
// readouts (`syncUI`/`syncVolume`), and generator picker for `ui/app.js`.

import { project, projectFps, makeGenerator, applyGenerator,
         addClip, removeClip, duration, clipsAt, changed, select,
         selectMany, isSelected, splitClip, trackCount, rippleTrim, rippleRemove, gapAt, closeGap,
         applyInput, clipsOf, hasPicture, isTrackLocked, setTrackLocked } from './project.js';
import { showMenu, keyLabel } from './menu.js';
import * as generators from './generator.js';
import * as assemble from './sequence.js';
import { analyzeClip, pending, tickAnalysis } from './analysis.js';
import * as marks from './marks.js';
import { stepKeyframe } from './keyframes.js';
import * as viewer from './viewer.js';
import { initResidency, tick as tickResidency } from './residency.js';
import * as output from './output.js';
import * as softcues from './softcues.js';
import * as monitor from './monitor.js';
import * as find from './find.js';
import * as timeline from './timeline.js';
import * as exporter from './export.js';
import { showProperties, showTransform, subjects } from './inspector.js';
import { timecode, clock } from './format.js';
import { setText } from './dom.js';
import { setIcon } from './icons.js';
import { chaseGraph, tickGraph, graphKey } from './graph/view.js';
import * as graphOverlay from './graph/overlay.js';
import * as shell from './shell.js';
import * as capture from './capture.js';
import { tickSources } from './sources.js';
import { transport, initTransport, setPlayhead, play, pause, togglePlay, step,
         applyAudioAll, applyFades, parkClip, tick as tickTransport } from './transport.js';
import * as report from './report.js';
import * as player from './player.js';

let ctx = null;
export function bindAppControlsContext(c) { ctx = c; }

let fullscreen = false;
let cropMode = false;

export function cropModeOf() { return cropMode; }

/// Lay a generator out: a clip whose source is a filter rather than a file.
///
/// **Everything past deciding what it is, is `openInput`'s path with the input
/// half taken out** — the same `addClip`, the same element, the same selection,
/// the same fit of the ruler. That is the whole claim `ui/project.js`'s header
/// makes about a generator being a clip, and it is worth noticing that this
/// function is short because of it.
///
/// The canvas's size and rate, where the filter has options to take them (see
/// `makeSpec`), falling back to the same 1920×1080 `buildSpec()` does for an
/// empty timeline — so a `testsrc` dropped first *is* the canvas rather than
/// making a 320×240 one out of libavfilter's default.
///
/// A generator that will not open says so and lays out nothing, exactly as a file
/// that will not open does: the message is libavfilter's own, which for a filter
/// this build does not have or an option it does not take is the only sentence
/// worth showing.
export function addGenerator(filter) {
    const settled = generators.settle(generators.makeSpec(filter, {
        width: project.width || 1920,
        height: project.height || 1080,
        fps: projectFps(),
    }));
    if (!settled.ok) { ctx.flash(settled.why); return null; }

    const clip = makeGenerator(settled);
    addClip(clip);
    viewer.attachClip(clip);
    select(clip, 'auto');
    ctx.dropzone.classList.add('hidden');
    setControlsEnabled(true);
    viewer.layout();
    timeline.fitView();
    setPlayhead(clip.start);
    showProperties();
    changed('open');
    ctx.flash(`${clip.name} on V${clip.track + 1}`);
    return clip;
}

/// New arguments for a generator clip, as somebody typed them.
///
/// Refused as a whole or applied as a whole: libavfilter reads the string when the
/// input is opened, so a filter that will not take it leaves the clip exactly as
/// it was and the reason is said out loud. `media` is untouched — how long the
/// clip is is the edit's number and not the filter's — but the picture's *size*
/// may well have changed, which is why the layout and the render's statements are
/// put back afterwards.
export function setGeneratorArgs(clip, text) {
    const want = generators.withArgs(clip.generator, text);
    const settled = generators.settle(want);
    if (!settled.ok) { ctx.flash(settled.why); return false; }
    if (settled.src === clip.src) return false;         // the same generator, retyped
    applyGenerator(clip, settled);
    // The element *is* the decoder and it is now decoding a different source, so
    // it is rebuilt rather than re-pointed — the same rule `reloadInput` follows.
    viewer.detachClip(clip);
    viewer.attachClip(clip);
    viewer.layout();
    setPlayhead(transport.t);
    changed('generator');
    return true;
}

/// An input has been reopened — a demuxer forced, an option set, a window
/// moved — so everything downstream of what it contains is put back.
///
/// The `<video>` is rebuilt rather than re-pointed: the element *is* the
/// decoder, and a decoder holding the file as it was opened before is exactly
/// what has just stopped being true.
export function reloadInput(input) {
    applyInput(input);
    for (const clip of clipsOf(input)) {
        viewer.detachClip(clip);
        viewer.attachClip(clip);
        clip.peaks = null;
        clip.film = null;
        analyzeClip(clip);
    }
    viewer.layout();
    setPlayhead(Math.min(transport.t, duration()));
    changed('inputs');
}

/// Open several files as one gesture. Dropping a morning's recordings is not
/// the same act as opening one file: past a couple of them the useful thing is
/// usually to see them all at once, so they go on separate tracks, all starting
/// at zero, and the canvas switches to a grid.
export function openBatch(paths) {
    // What was dropped is files; what is opened is inputs, and the two are not
    // the same count. Three hundred numbered PNGs are one input, so the rule
    // about a batch becoming a grid has to be counted after the grouping and
    // not before it — dropping a folder of frames is one clip, and it would
    // otherwise be three hundred tracks.
    const items = assemble.openables(paths);
    if (items.length === 1) return [ctx.openSpec(items[0].spec)];
    const grid = items.length >= 3;
    // Stack the batch above whatever is already there, or start at V1 when the
    // timeline is empty — `trackCount()` counts the spare lane, which is not a
    // track anything lives on yet.
    const base = grid ? (project.clips.length ? trackCount() - 1 : 0) : 0;
    const made = [];
    for (const item of items) {
        const clip = ctx.openSpec(item.spec,
                                  { quiet: true, track: grid ? base + made.length : undefined });
        if (clip) { if (grid) clip.start = 0; made.push(clip); }
    }
    if (!made.length) return made;
    if (grid) setLayout('grid');
    selectMany(made);
    timeline.fitView();
    // A grid starts at the top; a run of clips appended to the timeline starts
    // at the first one you just dropped, which is what you came to look at.
    setPlayhead(grid ? 0 : made[0].start);
    showProperties();
    changed('open');
    ctx.flash(`Opened ${made.length} clips` + (grid ? ' as a grid' : ''));
    return made;
}

/// Take the selection out. `ripple` closes the space it leaves, which is what
/// taking the head off a clip almost always wants: without it the render starts
/// on however many seconds of black the head was.
export function removeSelection(ripple = false) {
    const doomed = project.selection.slice();
    if (!doomed.length) return;
    const removeOne = (clip) => { viewer.detachClip(clip); removeClip(clip); };
    if (ripple) rippleRemove(doomed, removeOne);
    else for (const clip of doomed) removeOne(clip);
    if (!project.clips.length) {
        ctx.dropzone.classList.remove('hidden');
        setControlsEnabled(false);
        project.width = project.height = 0;
        project.layout = 'stack';
    }
    timeline.fitView();
    setPlayhead(Math.min(transport.t, duration()));
    showProperties();
    changed('remove');
    ctx.flash(removedNote(doomed, ripple));
}

/// Delete every clip that is not selected and close the gaps they leave: the
/// last step of cutting highlights out of a long recording, which was one
/// click and one Shift+Delete per piece between them.
export function keepOnlySelection() {
    const kept = project.selection.slice();
    const others = project.clips.filter((c) => !kept.includes(c));
    if (!kept.length || !others.length) return;
    selectMany(others);
    removeSelection(true);
    selectMany(kept.filter((c) => project.clips.includes(c)));
    timeline.fitView();
    setPlayhead(0);
    ctx.flash(`Kept ${kept.length} clip${kept.length === 1 ? '' : 's'}, ${clock(duration())} in all`);
}

/// What a delete says it did. **A piece is named as a piece**: after a split,
/// "Removed recording.mkv" read as the file itself gone from the edit, when
/// fourteen minutes of it had been.
function removedNote(doomed, ripple) {
    // A hole left in the middle of a track plays as black, and on a run of cuts
    // that is rarely what was meant: say so, and how it closes (its right-click,
    // "Close this gap"; Shift+Delete would not have left it).
    const holed = !ripple && doomed.some((d) =>
        project.clips.some((c) => c.track === d.track && c.start >= d.start + d.length - 1e-3));
    const gap = ripple ? ' and closed the gap'
              : holed ? ' — the gap plays as black (right-click it to close it)' : '';
    if (doomed.length !== 1) return `Deleted ${doomed.length} clips${gap}`;
    const c = doomed[0];
    const from = c.inPoint || 0, to = from + Math.max(0, c.length) * (c.speed || 1);
    const whole = from < 0.05 && !(c.media > 0 && to < c.media - 0.05);
    return whole ? `Deleted ${c.name} from the timeline${gap}`
                 : `Deleted ${clock(from)}–${clock(to)} of ${c.name}${gap}`;
}

/// Split every selected clip the playhead is inside. Splitting the selection
/// rather than "the clip under the playhead" is what makes it work on a stack:
/// one keypress can cut through four tracks at the same instant, or through
/// exactly the one you picked.
export function splitAtPlayhead() { splitAt(transport.t, true); }

/// Cut a clip down to the playhead from one end and close up behind it: `Q`
/// takes off everything before the playhead, `W` everything after. Keeping
/// seconds 2 to 5 of a clip is four keys — to 2, `Q`, to 3, `W` — where a split,
/// a split, two selections and two deletes left a gap to drag shut. The clips
/// cut are the selected ones the playhead is inside, else every clip under it.
/// Put the playhead on the keyframe before (`dir` < 0) or after it — of the
/// selected clips when there is a selection, of every clip otherwise. `Q` or
/// `W` there cuts at a place a copy can begin. Answers whether it moved.
export function toKeyframe(dir) {
    const k = stepKeyframe(transport.t, dir);
    if (k === null) {
        ctx.flash(dir < 0 ? 'No keyframe before the playhead' : 'No keyframe after the playhead');
        return false;
    }
    setPlayhead(k);
    return true;
}

export function trimToPlayhead(edge) {
    const t = transport.t;
    const inside = (c) => t > c.start + 1e-3 && t < c.start + c.length - 1e-3;
    const picked = project.selection.filter(inside);
    const targets = picked.length ? picked : clipsAt(t).filter(inside);
    if (!targets.length) { ctx.flash('No clip under the playhead to trim'); return 0; }
    let land = t;
    for (const c of targets) {
        rippleTrim(c, edge, t);
        if (edge === 'start') land = Math.min(land, c.start);
    }
    viewer.layout();
    // A tail trimmed at the end of the timeline left the playhead on the very
    // end, where no clip is, and the picture went black as if the trim had
    // lost it. It lands where End does instead: on the last frame.
    if (edge !== 'start' && !clipsAt(land).length) land = Math.max(0, land - 1e-4);
    setPlayhead(land);
    changed('moved');
    ctx.flash(edge === 'start' ? 'Trimmed the head to the playhead' : 'Trimmed the tail to the playhead');
    return targets.length;
}

/// The same cut, at a moment somebody handed over rather than at the playhead.
///
/// A measurement produces cut points — `blackdetect` found four stretches of
/// black, `scdet` found nine changes — and acting on one means cutting there,
/// which is this. It cuts every clip the moment falls inside rather than the
/// selection, because a list of moments is not a statement about what is
/// selected; `useSelection` is what the keyboard passes to keep `S` meaning
/// what it has always meant. Returns how many clips were actually cut, so a
/// caller applying nine points can say what happened rather than claiming nine.
export function splitAt(t, useSelection) {
    const targets = ((useSelection && project.selection.length)
                        ? project.selection : clipsAt(t))
        .filter((c) => t > c.start + 1e-3 && t < c.start + c.length - 1e-3);
    if (!targets.length) {
        if (useSelection) ctx.flash('Nothing to split here');
        return 0;
    }
    const halves = [];
    for (const c of targets) {
        const right = splitClip(c, t, (n) => { n.peaks = c.peaks; n.film = c.film; viewer.attachClip(n); });
        if (!right) continue;
        // A cut should not change how either half looks, and the graph's nodes
        // are pinned to clip ids — so the new half gets its own copy of
        // whatever was pinned to the whole. Without this, splitting a clip you
        // had put a filter on silently drops the filter off everything after
        // the cut.
        graphOverlay.cloneClip(c.id, right.id);
        halves.push(right);
    }
    // The right-hand halves become the selection: after a cut you are almost
    // always about to do something to what comes after it.
    if (halves.length) selectMany(halves);
    viewer.layout();
    setPlayhead(t);
    changed('split');
    if (useSelection) ctx.flash(halves.length === 1 ? 'Split' : `Split ${halves.length} clips`);
    return halves.length;
}

export function setLayout(mode) {
    if (project.layout === mode) return;
    project.layout = mode;
    viewer.refreshAll();
    updateCropUI();
    showProperties();
    ctx.flash(mode === 'grid' ? 'Grid layout' : 'Stacked layout');
    // A grid ignores every clip's placement and gives each an equal cell, so
    // this is a change to what the render produces and not to how it is being
    // looked at — which means the spine, the command bar and the document's
    // unsaved marker are all downstream of it. It went without saying while
    // nothing outside this file read `project.layout`; the compositor does.
    changed('edit');
}

// ── transport ──────────────────────────────────────────────────────────────
//
// The playhead itself is ui/transport.js — what moves, what is chased and what
// is adopted from a decoder. What is here is the strip of controls that drives
// it, and the readouts it drives back.

export function setControlsEnabled(on) {
    for (const b of [ctx.btnStart, ctx.btnPrev, ctx.btnPlay, ctx.btnNext, ctx.btnEnd, ctx.btnLoop, ctx.btnMute])
        b.disabled = !on;
    ctx.rateSel.disabled = !on;
}

export function toggleFullscreen() {
    fullscreen = !fullscreen;
    document.body.classList.toggle('fs', fullscreen);
    bro.settings.set('graphics.fullscreen', fullscreen);
    // The viewer changes size when the panels go away, so the canvas has to
    // be re-fitted before the next frame is presented.
    requestAnimationFrame(() => { viewer.layout(); updateCropUI(); });
}

// ── press-and-track, for every slider-shaped thing ─────────────────────────

function draggable(surface, onFraction, opts) {
    let dragging = false;
    const scrubs = opts && opts.scrubs;
    let resume = false;

    const fractionAt = (clientX) => {
        const r = surface.getBoundingClientRect();
        if (r.width <= 0) return 0;
        return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    };

    // `(fraction, press, release)`, which is the timeline's `onSeek` contract
    // and is one contract on purpose: the two surfaces that scrub are the only
    // callers that care, and both have to tell a hand that is still moving from
    // one that has stopped — the first marks a seek and the frame loop performs
    // it, the last performs it there and then, because a stopped hand causes no
    // further frames. A caller that does not care (the volume slider) reads the
    // fraction and ignores the rest.
    surface.addEventListener('mousedown', (e) => {
        dragging = true;
        // Dragging a playhead stops playback, the way every edit suite does.
        // It is also what keeps a drag cheap: while paused, a seek costs one
        // decode instead of also tearing down and refilling the audio ring.
        if (scrubs && transport.playing) { resume = true; pause(); }
        onFraction(fractionAt(e.clientX), true, false);
        e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
        if (dragging) onFraction(fractionAt(e.clientX), false, false);
    });
    document.addEventListener('mouseup', (e) => {
        if (!dragging) return;
        dragging = false;
        onFraction(fractionAt(e.clientX), false, true);
        if (resume) { resume = false; play(); }
    });
}

export function updateCropUI() {
    const cropbox = ctx.cropbox;
    const c = project.selected;
    // Nothing to crop where there is no picture: `placement()` hands back no
    // rectangle for one, and a crop box drawn against it would be a two-pixel
    // square in the corner of the stage inviting a gesture with no meaning.
    if (!cropMode || !c || !c.frame || !hasPicture(c)) {
        cropbox.classList.add('hidden');
        return;
    }
    const s = viewer.stageSize();
    const p = viewer.placement(c, s.w, s.h);
    const cr = c.xform.crop;
    cropbox.classList.remove('hidden');
    cropbox.style.left = (p.x + p.w * cr.l).toFixed(1) + 'px';
    cropbox.style.top = (p.y + p.h * cr.t).toFixed(1) + 'px';
    cropbox.style.width = Math.max(2, p.w * (1 - cr.l - cr.r)).toFixed(1) + 'px';
    cropbox.style.height = Math.max(2, p.h * (1 - cr.t - cr.b)).toFixed(1) + 'px';
}

// J/L shuttle: each press moves one step through the speed list, playing
// forward. (Reverse playback needs backwards decode, which is a later job.)
export function goToMark(dir) {
    const rows = marks.markRows(project.clips);
    const next = marks.markNear(rows, transport.t, dir);
    if (next) {
        setPlayhead(next.at);
        ctx.flash(marks.markLabel(next));
        return;
    }
    ctx.flash(rows.length
                  ? (dir < 0 ? 'No mark before this one' : 'No mark after this one')
                  : 'Nothing has been listened to yet — Find sounds on the Sources stage');
}

const RATES = [0.25, 0.5, 1, 1.5, 2, 4];
function nudgeRate(dir) {
    if (!project.clips.length) return;
    let i = RATES.indexOf(transport.rate);
    if (i < 0) i = RATES.indexOf(1);
    i = Math.max(0, Math.min(RATES.length - 1, i + dir));
    transport.rate = RATES[i];
    ctx.rateSel.value = String(RATES[i]);
    applyAudioAll();
    if (!transport.playing) play();
    ctx.flash(RATES[i] + '×');
}

// ── the frame loop ─────────────────────────────────────────────────────────

let lastTick = 0;
let lastViewerW = -1, lastViewerH = -1, lastLaneW = -1;
let lastWaiting = -1;
let lastBusy = '';

function frame(now) {
    const dt = lastTick ? Math.min(0.25, (now - lastTick) / 1000) : 0;
    lastTick = now;

    tickTransport(dt);

    // Open the clips the playhead is about to reach and close the ones it has
    // left. After the transport, so it works from where the playhead is *now*
    // rather than a frame behind — and from here rather than from `setPlayhead`,
    // because playback inside a long clip moves the playhead without seeking and
    // a look-ahead computed only on seeks would go stale exactly where the next
    // cut is.
    // The look-ahead is only worth having while the clips are what is on the
    // monitor — see ui/residency.js. What is under the playhead is opened either
    // way, which is what `tick` does before it looks at anything else.
    tickResidency(transport.t, !output.isShowing());

    // Two things that were not ready last frame: an input the finder is waiting
    // on, and an audition that has reached the end of the moment it was playing.
    if (ctx.hasAwaitingProbes()) ctx.settleProbes();
    find.tick();

    // A panel that changed size (window resize, fullscreen) has to be redrawn
    // from the analysis rather than stretched — a stretched waveform lies
    // about where the sound is.
    //
    // A panel that is not on screen measures zero, which is not a size it ever
    // has to be laid out for: the Output workspace hides the edit, and
    // relaying everything out to nothing and back costs a full re-layout each
    // way for a picture nobody was looking at. Remembering the last real size
    // also means coming back only redraws if the window actually changed.
    const viewerEl = ctx.viewerEl;
    if (viewerEl.clientWidth > 0 &&
        (viewerEl.clientWidth !== lastViewerW || viewerEl.clientHeight !== lastViewerH)) {
        lastViewerW = viewerEl.clientWidth;
        lastViewerH = viewerEl.clientHeight;
        viewer.layout();
        output.place();
        updateCropUI();
    }
    // The output preview rebuilds only once the edit has held still, because
    // re-pointing it opens every input the render reads. Here rather than on the
    // change channel for exactly that reason — see ui/output.js.
    output.chase();
    // Which picture is on the canvas. After `chase()`, because that is what
    // builds a render, and the answer is "is there one" — see the note there.
    ctx.syncOutputPicture();
    // Which cues are on screen now. Every frame and from here rather than from
    // the change channel, because what it draws is a function of the playhead
    // and the playhead moves without anything changing — and it writes to the
    // DOM only when the answer differs from the one already on the screen.
    softcues.tick(transport.t);
    // How loud what is leaving is. Every frame and from here rather than from a
    // change channel, because a level is what is happening *now* — and it is the
    // one caller of either reading, both of which clear as they are read.
    monitor.tick();
    // Watch the video lanes, not the waveform: the waveform is in the markup
    // and laid out from the first frame, so it never notices a lane that was
    // built a moment ago and has not been measured yet.
    const laneW = timeline.laneWidthPx();
    if (laneW > 0 && laneW !== lastLaneW) {
        lastLaneW = laneW;
        timeline.draw();
    }
    if (transport.playing) syncUI();
    // A fade moves under a still playhead too (a scrub), so every frame.
    applyFades();
    // How many clips are still being read. It changes without the playhead
    // moving and without the model changing — a document of seventy-five arrives
    // over the best part of a minute while nothing is playing — so nothing else
    // on this list would notice, and it is the only thing on the screen saying
    // that an edit which is already laid out is not yet fully drawn.
    const waiting = pending();
    if (waiting !== lastWaiting) { lastWaiting = waiting; ctx.needs('readouts'); }
    // ...and whether one of the five redraws is owed and known to be slow. Read
    // *before* `drawPending`, so the phrase goes up on the frame the work is
    // still owed rather than on the one after it has been done — which for
    // something that takes a single frame would be never. See `busyWord`.
    const busy = ctx.busyWord();
    if (busy !== lastBusy) { lastBusy = busy; ctx.needs('readouts'); }
    // And everything a change since the last frame marked out of date, drawn
    // once however many times it was marked. See `needs` for why this is here
    // rather than at each of the places that change something.
    ctx.drawPending();
    // The wires are drawn in screen coordinates against a canvas the size of
    // the viewport, so a stage that changed size has to redraw them. Same rule
    // as everything above: a measurement of zero is a hidden stage, not a
    // small one.
    chaseGraph();
    // The node previews are renders, and a render is watched from here for the
    // same reason the export's is: nothing calls back into JS.
    if (shell.currentStage() === 'graph') tickGraph();
    // The render is on a thread of its own in the host binary; this is the
    // only thing that looks at it, and only while its dialog is up.
    exporter.tick();
    // A recording is the same job slot watched from the same place, and it is
    // watched wherever you are standing: unlike a preview it cannot be
    // abandoned by walking away from the stage that started it.
    capture.tick();
    // What the render said, drained here rather than beside the progress bar:
    // a render started from the Write stage keeps going while you walk back to
    // the edit, and probing and playback log from wherever you are, so a
    // channel that only listened while one panel was up would have holes in it
    // exactly where somebody went to look at something.
    report.tick();
    report.chaseReport();
    // An input opened over a network answers on a thread of its own, and this
    // is the only thing that looks at it — from here rather than from the
    // Sources stage's own code for the reason the render's poll is here: a URL
    // typed on that stage goes on connecting while you walk to the timeline,
    // and a watcher that only ran while one panel was up would leave the card
    // saying "connecting" until somebody went back to look at it.
    tickSources();
    // What a clip looks and sounds like, for the span the timeline is showing.
    // From here rather than from `timeline.draw()` because a view that has come
    // to rest stops redrawing and it is the settling that decides a read is
    // wanted — and because a source *improving* under a clip, which is what a
    // local copy landing is, is not a view change at all.
    tickAnalysis();

    requestAnimationFrame(frame);
}

// ── readouts ───────────────────────────────────────────────────────────────

export function syncUI() {
    const t = transport.t;
    const d = duration();

    // Through `setText` because this runs on every frame of playback and only
    // the first of the three changes on one: `textContent =` replaces the text
    // node and marks the subtree for layout whether or not the words differ, so
    // the duration and the stats line were relaying themselves sixty times a
    // second to go on saying exactly what they said before.
    setIcon(ctx.btnPlay, transport.playing ? 'pause' : 'play');
    // The player counts as players do (2:13 of 1:10:08); a frame count is
    // for the editor, where a frame step has to show as one unit.
    setText(ctx.tcCurrent, player.active() ? playerClock(t, d) : timecode(t, projectFps()));
    setText(ctx.tcDuration, player.active() ? playerClock(d, d) : timecode(d, projectFps()));

    const f = d > 0 ? Math.max(0, Math.min(1, t / d)) : 0;
    const pct = (f * 100).toFixed(3) + '%';
    ctx.scrubPlayed.style.width = pct;
    ctx.scrubHead.style.left = pct;
    timeline.setPlayhead(t);

    const n = project.clips.length;
    const waiting = pending();
    const live = viewer.activeClips().length;
    // Beside "reading 12…" rather than anywhere new, because they are the same
    // kind of sentence: this line is where this application says what it is
    // doing that you did not ask about and have not been given yet.
    const busy = ctx.busyWord();
    setText(ctx.stats, n
        ? `${project.width}×${project.height}  ${n} clip${n === 1 ? '' : 's'}` +
          (live > 1 ? `  ${live} playing` : '') +
          (waiting ? `  reading ${waiting}…` : '') +
          (busy ? `  ${busy}…` : '')
        : '');
}

/// m:ss, or h:mm:ss when the whole runs an hour or more.
function playerClock(t, whole) {
    const s = Math.max(0, Math.floor(Number(t) || 0));
    const two = (n) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return whole >= 3600 ? `${h}:${two(m)}:${two(sec)}` : `${Math.floor(s / 60)}:${two(sec)}`;
}

/// What the player's keys do (ui/player.js `key`).
const playerActs = {
    seekBy: (d) => setPlayhead(Math.max(0, Math.min(transport.t + d, Math.max(0, duration() - 1e-4)))),
    seekTo: (t) => setPlayhead(Math.max(0, Math.min(t, Math.max(0, duration() - 1e-4)))),
    step: (n) => step(n),
    volumeBy: (d) => {
        transport.volume = Math.max(0, Math.min(1, transport.volume + d));
        if (transport.muted && d > 0) transport.muted = false;
        applyAudioAll();
        syncVolume();
    },
    mute: () => ctx.btnMute.click(),
};

export function syncVolume() {
    const v = transport.muted ? 0 : transport.volume;
    const pct = (v * 100).toFixed(1) + '%';
    ctx.volFill.style.width = pct;
    ctx.volHead.style.left = pct;
    setIcon(ctx.btnMute, transport.muted ? 'muted' : 'volume');
    ctx.btnMute.classList.toggle('on', transport.muted);
}

export function setCropMode(on) {
    cropMode = on;
    document.body.classList.toggle('cropping', on);
    const btn = ctx.el('btn-crop');
    if (btn) btn.classList.toggle('on', on);
    updateCropUI();
    if (project.selected) showTransform(project.selected);
    // The Transform and Crop rows are below the clip's track, opacity, speed
    // and sound, out of sight in a short panel; turning the handles on is
    // asking about the picture, so they are brought into view.
    if (on) {
        const rows = document.querySelector('#transform [data-crop]');
        if (rows) rows.scrollIntoView({ block: 'nearest' });
    }
    ctx.flash(on ? 'Crop handles on' : 'Crop handles off');
}

// ── right click ────────────────────────────────────────────────────────────

/// What a right click on the timeline offers, by what it landed on. Every item
/// is a command that already exists on a key or a button, named for what it
/// does, with the key beside it — so a menu is also where the keys are learned.
/// The ones that cut ("here") act at the moment clicked: the playhead goes
/// there first, which is also where the picture is of what was cut.
function timelineMenu(what, e) {
    const items = timelineItems(what);
    if (items) showMenu(e.clientX, e.clientY, items);
}

function timelineItems(what) {
    const K = keyLabel;
    const fit = { label: 'Show the whole timeline', keys: '0', action: () => timeline.fitView() };
    const zoomHere = (f) => () => timeline.zoomBy(f, what.t);
    const playheadHere = { label: 'Move the playhead here', action: () => setPlayhead(what.t) };
    let items;
    if (what.area === 'clip') {
        const clip = what.clip;
        if (!isSelected(clip)) select(clip, 'set');
        const many = project.selection.length > 1;
        const them = many ? `${project.selection.length} clips` : 'clip';
        const inside = what.t > clip.start + 1e-3 && what.t < clip.start + clip.length - 1e-3;
        const at = (fn) => () => { setPlayhead(what.t); fn(); };
        const muted = project.selection.every((c) => c.muted);
        const nudge = (d) => () => {
            for (const c of project.selection) c.track = Math.max(0, Math.min(7, c.track + d));
            viewer.layout();
            setPlayhead(transport.t);
            showProperties();
            changed('moved');
        };
        // "here" is where the click was on the timeline; from the picture it
        // is the playhead, and the menu says so.
        const here = what.atPlayhead ? 'at the playhead' : 'here';
        const toHere = what.atPlayhead ? 'to the playhead' : 'to here';
        items = [
            { label: `Split ${here}`, keys: 'S', disabled: !inside, action: at(splitAtPlayhead) },
            { label: `Cut off everything before ${what.atPlayhead ? 'the playhead' : 'here'}`,
              keys: 'Q', disabled: !inside,
              title: `Trim the start of the clip ${toHere} and close the gap`,
              action: at(() => trimToPlayhead('start')) },
            { label: `Cut off everything after ${what.atPlayhead ? 'the playhead' : 'here'}`,
              keys: 'W', disabled: !inside,
              title: `Trim the end of the clip ${toHere} and close the gap`,
              action: at(() => trimToPlayhead('end')) },
            '-',
            { label: 'Crop…', keys: 'C', disabled: many || !hasPicture(clip),
              action: () => setCropMode(true) },
            { label: muted ? `Unmute ${them}` : `Mute ${them}`, keys: '',
              action: () => {
                  for (const c of project.selection) c.muted = !muted;
                  applyAudioAll();
                  timeline.draw();
                  showProperties();
                  changed('audio');
              } },
            { label: 'Move up a track', disabled: project.selection.every((c) => c.track >= 7),
              action: nudge(1) },
            { label: 'Move down a track', disabled: project.selection.every((c) => c.track <= 0),
              action: nudge(-1) },
            '-',
            { label: `Delete ${them}`, keys: K('Backspace'), action: () => removeSelection(false) },
            { label: `Delete ${them} and close the gap`, keys: K('Shift+Backspace'),
              action: () => removeSelection(true) },
            { label: many ? `Keep only these ${project.selection.length}` : 'Keep only this clip',
              disabled: project.selection.length >= project.clips.length,
              title: 'Delete every other clip and close the gaps — split out the moments you want, ' +
                     'select them, and this is the last step',
              action: keepOnlySelection },
        ];
    } else if (what.area === 'lane' || what.area === 'audio') {
        const gens = generators.pictureSources();
        const gap = what.area === 'lane' ? gapAt(what.track, what.t) : null;
        items = [
            playheadHere,
            ...(gap ? [{
                label: `Close this gap (${clock(gap.to - gap.from)})`,
                title: 'Move everything after it up to meet what is before it',
                action: () => {
                    if (!closeGap(what.track, what.t)) return;
                    timeline.fitView();
                    setPlayhead(Math.min(transport.t, duration()));
                    changed('moved');
                    ctx.flash(`Closed a ${clock(gap.to - gap.from)} gap`);
                },
            }] : []),
            { label: 'Add a generated clip', disabled: !gens.length,
              items: gens.map((f) => ({ label: f.name, title: f.description || '',
                                        action: () => addGenerator(f.name) })) },
            '-',
            { label: 'Select every clip', keys: K('Mod+A'), disabled: !project.clips.length,
              action: () => selectMany(project.clips.slice()) },
            fit,
        ];
    } else if (what.area === 'ruler') {
        items = [
            playheadHere,
            '-',
            { label: 'Zoom in here', keys: '+', action: zoomHere(1 / 1.5) },
            { label: 'Zoom out here', keys: '−', action: zoomHere(1.5) },
            fit,
        ];
    } else if (what.area === 'head') {
        const locked = isTrackLocked(what.track);
        items = [
            { label: 'Ripple with the other locked tracks', checked: locked,
              title: 'A ripple edit on a locked track moves every locked track with it',
              action: () => { if (setTrackLocked(what.track, !locked)) changed('lock'); } },
        ];
    }
    return items;
}

/// A right click on a clip's picture: how it sits in the frame, then the same
/// clip menu the timeline gives it, about the moment the playhead is on.
function pictureMenu(clip, e) {
    if (!isSelected(clip)) select(clip, 'set');
    const xf = (write) => () => {
        for (const k of subjects()) write(k.xform);
        viewer.refreshAll();
        updateCropUI();
        showProperties();
        changed('edit');
    };
    const fit = clip.xform.fit;
    // **The still in front of you, from the picture itself.** The way to it was
    // the Write stage set up as image2, one picture, one frame — and set back
    // after. This writes the render's frame (the composite, every filter) and
    // leaves Write alone.
    const saveFrame = () => {
        if (typeof showSaveFileDialog !== 'function') return;
        const t = transport.t;
        const name = `${String(clip.path || 'frame').replace(/\.[^./\\]*$/, '')}-${t.toFixed(2)}s.png`;
        const path = showSaveFileDialog('Picture|png;jpg;bmp;webp', name);
        if (!path) return;
        const why = exporter.saveStill(path, t);
        ctx.flash(why || `Saving the frame at ${clock(t)}…`);
    };
    const items = [
        { label: 'Save this frame as a picture…', action: saveFrame },
        '-',
        { label: 'Fit inside the frame', checked: fit === 'contain', action: xf((x) => { x.fit = 'contain'; }) },
        { label: 'Fill the frame (crop the overflow)', checked: fit === 'cover', action: xf((x) => { x.fit = 'cover'; }) },
        { label: 'Stretch to the frame', checked: fit === 'stretch', action: xf((x) => { x.fit = 'stretch'; }) },
        { label: 'Actual size (1:1)', checked: fit === 'actual', action: xf((x) => { x.fit = 'actual'; }) },
        { label: 'Reset position and zoom', action: xf((x) => { x.panX = x.panY = 0; x.zoom = 1; }) },
        { label: 'Reset the crop', action: xf((x) => { x.crop = { l: 0, t: 0, r: 0, b: 0 }; }) },
        '-',
    ];
    const rest = timelineItems({ area: 'clip', clip, track: clip.track, t: transport.t,
                                 atPlayhead: true });
    showMenu(e.clientX, e.clientY, items.concat(rest || []));
}

export function initAppControls() {
    timeline.onContextMenu(timelineMenu);
    const {
        el, stage, cropbox, dropzone, scrub, volume,
        btnStart, btnPrev, btnPlay, btnNext, btnEnd, btnLoop, btnMute, btnFull, rateSel,
    } = ctx;

    setControlsEnabled(false);

    // Which clips hold a decoder. The two presses are the viewer's own, handed over
    // whole — `ui/residency.js` decides *when*, and deliberately knows nothing about
    // how an element is built or what it costs to place one.
    initResidency({
        // Built *and put where the playhead is*, because the two are one act: a
        // decoder that arrived without a seek is a decoder at zero, and playback
        // reads one as a timecode. See `parkClip`.
        attach: (clip) => { viewer.attachClip(clip); parkClip(clip); },
        detach: (clip) => viewer.detachClip(clip),
    });

    initTransport({
        changed: () => syncUI(),
        // Keeping the playhead in view is the timeline's business, and it only
        // redraws when the window it is showing actually moved.
        // A reveal while paused is a step somebody pressed: they are asking to
        // see the playhead, wherever the window was held.
        reveal: (t) => {
            if (!transport.playing) timeline.followPlayhead();
            if (timeline.revealTime(t)) timeline.draw();
        },
        started: () => timeline.followPlayhead(),
    });

    btnPlay.addEventListener('click', togglePlay);
    btnStart.addEventListener('click', () => setPlayhead(0));
    btnEnd.addEventListener('click', () => setPlayhead(Math.max(0, duration() - 1e-4)));
    btnPrev.addEventListener('click', () => step(-1));
    btnNext.addEventListener('click', () => step(1));

    btnLoop.addEventListener('click', () => {
        transport.loop = !transport.loop;
        btnLoop.classList.toggle('on', transport.loop);
        ctx.flash(transport.loop ? 'Loop on' : 'Loop off');
    });

    btnMute.addEventListener('click', () => {
        transport.muted = !transport.muted;
        applyAudioAll();
        syncVolume();
        ctx.flash(transport.muted ? 'Muted' : 'Unmuted');
    });

    rateSel.addEventListener('change', () => {
        transport.rate = parseFloat(rateSel.value);
        applyAudioAll();
        ctx.flash(rateSel.value + '×');
    });

    btnFull.addEventListener('click', toggleFullscreen);
    player.initPlayer({
        fullscreen: toggleFullscreen,
        isFullscreen: () => fullscreen,
        // What the player put off when it opened the file (ui/app-playback.js
        // PLAYER_OPEN): the clip selected and the editor's panels drawn.
        editor: () => {
            if (project.clips.length && !project.selection.length) selectMany([project.clips[0]]);
            ctx.needs('timeline', 'readouts', 'spine');
        },
    });

    draggable(scrub, (f, press, release) => {
        // The far end of the bar is the last frame, as End and a play that runs
        // out are: the duration itself is one past it, nothing is there to show,
        // and the viewer went black at "00:00:10:00".
        const t = Math.min(f * duration(), Math.max(0, duration() - 1e-4));
        if (release) {
            ctx.finalSeek(t);
        } else if (press) {
            setPlayhead(t);
        } else {
            ctx.scheduleSeek(t);
        }
    }, { scrubs: true });
    draggable(volume, (f) => {
        transport.volume = f;
        if (f > 0 && transport.muted) transport.muted = false;
        applyAudioAll();
        syncVolume();
    });

    // ── the viewer: pan, zoom and crop the picture ─────────────────────────────

    stage.addEventListener('contextmenu', (e) => {
        const r = stage.getBoundingClientRect();
        const hit = viewer.clipAtPoint(e.clientX - r.left, e.clientY - r.top);
        if (!hit) return;
        e.preventDefault();
        pictureMenu(hit, e);
    });

    stage.addEventListener('wheel', (e) => {
        const r = stage.getBoundingClientRect();
        const hit = viewer.clipAtPoint(e.clientX - r.left, e.clientY - r.top);
        const c = hit || project.selected;
        if (!c) return;
        // By how far the wheel went, as on the timeline (`wheelNotches`): a
        // sideways swipe is not a zoom, and a trackpad is not a run of notches.
        const notches = timeline.wheelNotches(e).dy;
        if (!notches) { e.preventDefault(); return; }
        const f = Math.pow(1.1, -notches);
        // Scaling the whole selection at once is the useful version when a grid of
        // twelve wants pushing in together — but only when the pointer is over one
        // of them, so a stray wheel on the background changes nothing.
        const list = hit && isSelected(hit) ? subjects() : [c];
        for (const k of list) k.xform.zoom = Math.max(0.05, Math.min(20, k.xform.zoom * f));
        viewer.refreshAll();
        updateCropUI();
        showTransform(project.selected || c);
        e.preventDefault();
    });

    // Dragging the picture pans it. In crop mode the same gesture on a handle
    // trims an edge instead, which is why the handles sit above this.
    {
        let pan = null;
        stage.addEventListener('mousedown', (e) => {
            // A right press is a menu (below), not a pan.
            if (e.button !== 0) return;
            if (cropMode) return;
            // Clicking a picture picks it. With several clips on screen — a stack
            // or a grid — "the selected one" and "the one you are pointing at"
            // have to be the same thing or panning moves the wrong picture.
            const r = stage.getBoundingClientRect();
            const hit = viewer.clipAtPoint(e.clientX - r.left, e.clientY - r.top);
            if (hit) select(hit, (e.ctrlKey || e.metaKey || e.shiftKey) ? 'add' : 'set');
            const c = project.selected;
            if (!c) return;
            pan = { x: e.clientX, y: e.clientY, px: c.xform.panX, py: c.xform.panY, clip: c };
            e.preventDefault();
        });
        document.addEventListener('mousemove', (e) => {
            if (!pan) return;
            const s = viewer.stageSize();
            // In a grid the pan is a fraction of the cell, not of the canvas, so
            // the picture keeps up with the pointer in a small cell too.
            const p = viewer.placement(pan.clip, s.w, s.h);
            const bw = p.cell ? p.cell.w : s.w, bh = p.cell ? p.cell.h : s.h;
            // Only the picture under the pointer moves, even with several clips
            // selected: a drag is aimed at a thing on screen, and sliding the other
            // three by the same amount is never what it meant.
            pan.clip.xform.panX = pan.px + (e.clientX - pan.x) / Math.max(1, bw);
            pan.clip.xform.panY = pan.py + (e.clientY - pan.y) / Math.max(1, bh);
            viewer.refresh(pan.clip);
            updateCropUI();
        });
        document.addEventListener('mouseup', () => {
            if (pan) showTransform(project.selected);
            pan = null;
        });
    }

    // Crop handles. Each edge maps a pixel drag back to a fraction of the placed
    // picture, so a handle stays under the pointer whatever the zoom is.
    //
    // **Inside the box, a drag places the cropped piece in the frame**: what
    // is in the crop stays what it is and the whole window moves, which is a
    // pan. With Alt the box stays where it is and the picture slides under
    // it, which is choosing what the crop holds. It used to be neither: the
    // window slid over the source and moved with it, so the piece cropped
    // changed and could not be put anywhere but where it already was.
    {
        let grab = null;
        for (const h of cropbox.querySelectorAll('.ch')) {
            h.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                const c = project.selected;
                if (!c) return;
                const s = viewer.stageSize();
                const place = viewer.placement(c, s.w, s.h);
                grab = {
                    clip: c, edge: h.getAttribute('data-h'),
                    x: e.clientX, y: e.clientY,
                    crop: Object.assign({}, c.xform.crop),
                    px: c.xform.panX, py: c.xform.panY,
                    // The pan's unit: the cell in a grid, else the canvas.
                    bw: Math.max(1, place.cell ? place.cell.w : s.w),
                    bh: Math.max(1, place.cell ? place.cell.h : s.h),
                    slide: e.altKey,
                    place,
                };
                e.preventDefault();
                e.stopPropagation();
            });
        }
        document.addEventListener('mousemove', (e) => {
            if (!grab) return;
            const dx = (e.clientX - grab.x) / Math.max(1, grab.place.w);
            const dy = (e.clientY - grab.y) / Math.max(1, grab.place.h);
            const c = grab.clip.xform.crop;
            const o = grab.crop;
            const lim = 0.98;
            if (grab.edge === 'move' && !grab.slide) {
                grab.clip.xform.panX = grab.px + (e.clientX - grab.x) / grab.bw;
                grab.clip.xform.panY = grab.py + (e.clientY - grab.y) / grab.bh;
            } else if (grab.edge === 'move') {
                // The picture follows the pointer under a box that holds still:
                // the window moves the other way over the source by as much,
                // and the pan takes the box back to where it was.
                const mx = Math.max(-o.l, Math.min(o.r, -dx));
                const my = Math.max(-o.t, Math.min(o.b, -dy));
                c.l = o.l + mx; c.r = o.r - mx;
                c.t = o.t + my; c.b = o.b - my;
                grab.clip.xform.panX = grab.px - mx * grab.place.w / grab.bw;
                grab.clip.xform.panY = grab.py - my * grab.place.h / grab.bh;
            } else {
                if (grab.edge.indexOf('w') >= 0) c.l = Math.max(0, Math.min(lim - o.r, o.l + dx));
                if (grab.edge.indexOf('e') >= 0) c.r = Math.max(0, Math.min(lim - o.l, o.r - dx));
                if (grab.edge.indexOf('n') >= 0) c.t = Math.max(0, Math.min(lim - o.b, o.t + dy));
                if (grab.edge.indexOf('s') >= 0) c.b = Math.max(0, Math.min(lim - o.t, o.b - dy));
            }
            viewer.refresh(grab.clip);
            updateCropUI();
            showTransform(grab.clip);
        });
        document.addEventListener('mouseup', () => { grab = null; });
    }

    // ── keyboard ───────────────────────────────────────────────────────────────

    document.addEventListener('keydown', (e) => {
        const tag = e.target && e.target.tagName;
        const active = document.activeElement;
        const activeTag = active && active.tagName;
        if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA' ||
            activeTag === 'SELECT' || activeTag === 'INPUT' || activeTag === 'TEXTAREA' ||
            (active && active.isContentEditable)) return;

        // The player has its own keys, and the editor's (which edit) are not
        // among them; the document's Ctrl / Cmd keys still reach below.
        if (player.active() && !e.ctrlKey && !e.metaKey) {
            player.key(e, playerActs);
            e.preventDefault();
            return;
        }
        // Along the chain, wherever you are.
        if (e.key === '[' || e.key === ']') {
            shell.step(e.key === ']' ? 1 : -1);
            e.preventDefault();
            return;
        }
        // Number keys 1-6 switch stages globally.
        if (['1', '2', '3', '4', '5', '6'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
            const idx = parseInt(e.key, 10) - 1;
            const stList = shell.stages();
            if (stList[idx]) {
                shell.goTo(stList[idx]);
                e.preventDefault();
                return;
            }
        }
        // The document, from every stage.
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
            ctx.saveDocument(e.shiftKey);
            e.preventDefault();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'o' || e.key === 'O')) {
            ctx.openDocument();
            e.preventDefault();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'n' || e.key === 'N')) {
            ctx.newDocument();
            e.preventDefault();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
            ctx.stepHistory(!e.shiftKey);
            e.preventDefault();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
            ctx.stepHistory(false);
            e.preventDefault();
            return;
        }
        // The report drawer is reachable from every stage.
        if (e.key === 'r' || e.key === 'R') {
            report.setOpen(!report.isOpen());
            e.preventDefault();
            return;
        }

        // Graph stage gets first option to handle node-level keyboard events.
        if (shell.currentStage() === 'graph') {
            if (graphKey(e)) { e.preventDefault(); return; }
        }

        // Exporter (Encode stage) has its own preview player keyboard controls.
        if (exporter.isOpen()) {
            if (e.key === ' ') { exporter.togglePreviewPlay(); e.preventDefault(); return; }
            if (e.key === 'ArrowLeft') { exporter.stepPreviewBy(-1); e.preventDefault(); return; }
            if (e.key === 'ArrowRight') { exporter.stepPreviewBy(1); e.preventDefault(); return; }
        }

        // Letter-based stage navigation shortcuts (when plain keys pressed).
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
            if (e.key === 'e') { shell.goTo('encode'); e.preventDefault(); return; }
            if (e.key === 'i') { shell.goTo('sources'); e.preventDefault(); return; }
            if (e.key === 'd') { shell.goTo('capture'); e.preventDefault(); return; }
            if (e.key === 'n') { shell.goTo('graph'); e.preventDefault(); return; }
        }

        // Global transport & stage-local shortcuts
        switch (e.key) {
            // Transport controls (global across stages)
            case ' ':          togglePlay(); break;
            case 'ArrowLeft':  if (e.altKey) toKeyframe(-1);
                               else if (e.shiftKey) setPlayhead(transport.t - 1); else step(-1);
                               break;
            case 'ArrowRight': if (e.altKey) toKeyframe(1);
                               else if (e.shiftKey) setPlayhead(transport.t + 1); else step(1);
                               break;
            case '<':          toKeyframe(-1); break;
            case '>':          toKeyframe(1); break;
            case 'Home':       setPlayhead(0); break;
            case 'End':        setPlayhead(Math.max(0, duration() - 1e-4)); break;
            case 'j':          nudgeRate(-1); break;
            case 'k':          pause(); break;
            case 'l':          nudgeRate(1); break;
            case 'm':          btnMute.click(); break;
            case ',':          goToMark(-1); break;
            case '.':          goToMark(1); break;

            // Stage-local hotkeys (Compose stage only)
            case 'f':          if (shell.currentStage() === 'compose') toggleFullscreen(); else return; break;
            case 'c':          if (shell.currentStage() === 'compose') setCropMode(!cropMode); else return; break;
            case 's':          if (shell.currentStage() === 'compose') splitAtPlayhead(); else return; break;
            case 'g':          if (shell.currentStage() === 'compose') setLayout(project.layout === 'grid' ? 'stack' : 'grid'); else return; break;
            case 'o':          if (shell.currentStage() === 'compose') ctx.setOutputPreview(!output.isOn()); else return; break;
            case 't':          if (shell.currentStage() === 'compose') ctx.setSoftCues(!softcues.isOn()); else return; break;
            // What a drag on a clip means. The letters are the ones every editor
            // uses for these four, which is worth more than any letter this
            // application could pick on its own.
            // The finder, on the key every list of things has used for a search box
            // since before this application existed. Silently nothing when there is
            // no corpus, because the absence of one is the ordinary case and not a
            // condition worth a message.
            case '/':          if (shell.currentStage() === 'compose') find.setOn(!find.isOn()); else return; break;
            case 'v':          if (shell.currentStage() === 'compose') timeline.setEditMode('select'); else return; break;
            case 'b':          if (shell.currentStage() === 'compose') timeline.setEditMode('ripple'); else return; break;
            case 'y':          if (shell.currentStage() === 'compose') timeline.setEditMode('slip'); else return; break;
            case 'x':          if (shell.currentStage() === 'compose') timeline.setEditMode('rate'); else return; break;
            case 'a':          if ((e.ctrlKey || e.metaKey) && shell.currentStage() === 'compose') selectMany(project.clips.slice());
                               else return;
                               break;
            // Backspace too: the key labelled delete on a Mac keyboard sends it.
            case 'Delete':
            case 'Backspace':  if (shell.currentStage() === 'compose') removeSelection(e.shiftKey); else return; break;
            case 'q':          if (shell.currentStage() === 'compose') trimToPlayhead('start'); else return; break;
            case 'w':          if (shell.currentStage() === 'compose') trimToPlayhead('end'); else return; break;
            case '+': case '=': if (shell.currentStage() === 'compose') timeline.zoomBy(1 / 1.5, transport.t); else return; break;
            case '-':          if (shell.currentStage() === 'compose') timeline.zoomBy(1.5, transport.t); else return; break;
            case '0':          if (shell.currentStage() === 'compose') timeline.fitView(); else return; break;
            case 'Escape':     if (cropMode) setCropMode(false);
                               else if (project.selection.length > 1) select(project.selected);
                               else if (fullscreen) toggleFullscreen();
                               else if (shell.currentStage() !== 'compose') shell.goTo('compose');
                               else return;
                               break;
            default: return;
        }
        e.preventDefault();
    });

    // ── drag and drop ──────────────────────────────────────────────────────────

    document.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (!project.clips.length) dropzone.classList.add('over');
    });
    document.addEventListener('dragleave', () => dropzone.classList.remove('over'));
    document.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('over');
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files) return;
        const paths = Array.from(files, (f) => f.path || f.name);
        // One file dropped on the player is the next thing to watch; anything
        // more (or a document) is editing, and the editor comes back for it.
        if (player.active()) {
            if (paths.length === 1 && !/\.fbro$/i.test(paths[0])) { ctx.playFile(paths[0]); return; }
            player.leave();
        }
        openBatch(paths);
    });

    requestAnimationFrame(frame);
    syncVolume();

    el('btn-zoom-in').addEventListener('click', () => timeline.zoomBy(1 / 1.5, transport.t));
    el('btn-zoom-out').addEventListener('click', () => timeline.zoomBy(1.5, transport.t));
    el('btn-zoom-fit').addEventListener('click', () => timeline.fitView());
    for (const b of document.querySelectorAll('[data-edit-mode]'))
        b.addEventListener('click', () => timeline.setEditMode(b.dataset.editMode));

    el('btn-split').addEventListener('click', splitAtPlayhead);
    el('btn-crop').addEventListener('click', () => setCropMode(!cropMode));
    el('btn-output').addEventListener('click', () => ctx.setOutputPreview(!output.isOn()));
    el('btn-cues').addEventListener('click', () => ctx.setSoftCues(!softcues.isOn()));
    el('btn-export').addEventListener('click', () => shell.goTo('encode'));

    // ── the generator picker ───────────────────────────────────────────────────
    //
    // **The list is libavfilter's**, filtered to the sources that write a picture —
    // see `pictureSources()`. Filled in once at startup, because the registry does
    // not change while the process is running, and it is the same walk the Graph
    // stage's palette does.
    //
    // A `<select>` rather than a button and a dialog: the choice *is* which filter,
    // there is nothing else to ask (the length is `GENERATOR_SECONDS` and the
    // arguments are the canvas's), and a dialog in front of a colour card would be a
    // question with no information in it. It falls back to its own first entry after
    // every pick so that picking the same one twice lays out two.
    const btnAddGen = el('btn-add-gen');
    if (btnAddGen) {
        let popover = null;
        const closePopover = () => {
            if (popover && popover.parentNode) {
                popover.parentNode.removeChild(popover);
            }
            popover = null;
        };

        btnAddGen.addEventListener('click', (e) => {
            e.stopPropagation();
            if (popover) {
                closePopover();
                return;
            }
            const gens = generators.pictureSources();
            if (!gens.length) return;

            popover = document.createElement('div');
            popover.className = 'gen-popover';

            for (const f of gens) {
                const item = document.createElement('div');
                item.className = 'gen-popover-item';

                const nameEl = document.createElement('span');
                nameEl.className = 'gen-popover-name';
                nameEl.textContent = f.name;

                item.appendChild(nameEl);

                if (f.description) {
                    const descEl = document.createElement('span');
                    descEl.className = 'gen-popover-desc';
                    descEl.textContent = f.description;
                    item.appendChild(descEl);
                }

                item.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    addGenerator(f.name);
                    closePopover();
                });
                popover.appendChild(item);
            }

            // Opened from the button, so it opens *at* the button: above it, its
            // left edge under the button's, held inside the window. Placed
            // against its parent it came up at the window's far left, half a
            // screen from the press that opened it.
            document.body.appendChild(popover);
            const r = btnAddGen.getBoundingClientRect();
            const w = popover.offsetWidth || 300;
            popover.style.position = 'fixed';
            popover.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - w - 4))}px`;
            popover.style.bottom = `${Math.max(4, window.innerHeight - r.top + 4)}px`;
            popover.style.top = 'auto';

            const onOutsideClick = (ev) => {
                if (popover && !popover.contains(ev.target) && ev.target !== btnAddGen) {
                    closePopover();
                    document.removeEventListener('click', onOutsideClick);
                }
            };
            setTimeout(() => document.addEventListener('click', onOutsideClick), 0);
        });
    }
}
