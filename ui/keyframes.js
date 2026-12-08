// Where the keyframes are, on the Compose timeline.
//
// **A lossless cut can only begin at a keyframe**, and the Write stage has long
// said where they are for a copied stream (`export/copy.js`). This is the same
// list on the timeline, where the cut is made: a tick on each clip where its
// file has a keyframe, and `,` / `.` to put the playhead on the one before or
// after it. `Q` there takes the head off at a keyframe, which is a copy that
// begins exactly where the clip does.
//
// One list, read once per input: `keyframesOfInput` is the Write stage's own
// cache, so the two stages cannot come to disagree about where a keyframe is.

import { project, hasPicture, isGenerator } from './project.js';
import { sourceSpan, sourceTime, timelineTime } from './project-edits.js';
import { keyframesOfInput, keyframesInWindow, KEYFRAME_WINDOW } from './export/copy.js';

/// A clip's keyframes, as timeline times, inside the part of its file it shows.
/// Empty for a clip with no picture, a generator, or a file whose keyframes
/// could not be read.
///
/// `view`, when given, is the part of the timeline on screen (`{ from, to }`,
/// timeline seconds). Past the end of a whole-file list that stopped short (a
/// scan out of time on an index-less file), the windows of the file that part
/// shows are scanned too (`keyframesInWindow`) — when it is at most
/// `WINDOW_SPAN` seconds of the file, which is zoomed in far enough for ticks to
/// be drawn at all, so a fitted six-hour timeline does not ask for six hours.
export function clipKeyframes(clip, view = null) {
    if (!clip || !hasPicture(clip) || isGenerator(clip) || !clip.input) return [];
    const list = keyframesOfInput(clip.input, -1);
    if (!list || !list.times) return [];
    const from = clip.inPoint;
    const to = clip.inPoint + sourceSpan(clip);
    // The list counts from the stream's first packet and a clip's in-point from
    // the container's start; `offset` is the difference (`KeyframeList`).
    const shift = Number(list.offset) || 0;
    const times = list.complete || !view ? list.times : extended(clip, list, view, shift);
    if (!times.length) return [];
    const out = [];
    for (const raw of times) {
        const k = raw + shift;
        if (k < from - 1e-6) continue;
        if (k > to + 1e-6) break;
        out.push(timelineTime(clip, k));
    }
    return out;
}

/// The most of a file, in seconds, a view may show for its windows to be read.
const WINDOW_SPAN = 4 * KEYFRAME_WINDOW;

/// `list.times` and, after its last entry, those of the windows `view` shows.
function extended(clip, list, view, shift) {
    const known = list.times.length ? list.times[list.times.length - 1] : -1;
    // The part of the clip on screen, on the stream's clock.
    const a = Math.max(clip.inPoint, sourceTime(clip, view.from)) - shift;
    const b = Math.min(clip.inPoint + sourceSpan(clip), sourceTime(clip, view.to)) - shift;
    if (!(b > known) || b - a > WINDOW_SPAN) return list.times;
    const out = list.times.slice();
    const first = Math.max(0, Math.floor(Math.max(a, known) / KEYFRAME_WINDOW));
    for (let i = first; i <= Math.floor(b / KEYFRAME_WINDOW); i++)
        for (const t of keyframesInWindow(clip.input, -1, i))
            if (t > known + 1e-6 && (!out.length || t > out[out.length - 1] + 1e-6)) out.push(t);
    return out;
}

/// The nearest keyframe strictly before (`dir` < 0) or after (`dir` > 0) time
/// `t`, across every clip on the timeline — or across the selected clips, when
/// there is a selection, so a keyframe of a clip on another track does not get
/// in the way of the one being cut. Null when there is none that way.
export function stepKeyframe(t, dir) {
    const pool = project.selection.length ? project.selection : project.clips;
    let best = null;
    // A window either side of the playhead, so a step past the end of a list
    // that stopped short reads the next stretch rather than finding nothing.
    const near = { from: t - KEYFRAME_WINDOW, to: t + KEYFRAME_WINDOW };
    for (const clip of pool) {
        for (const k of clipKeyframes(clip, near)) {
            if (dir < 0 ? k < t - 1e-4 && (best === null || k > best)
                        : k > t + 1e-4 && (best === null || k < best)) best = k;
        }
    }
    return best;
}
