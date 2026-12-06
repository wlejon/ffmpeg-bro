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
import { sourceSpan, timelineTime } from './project-edits.js';
import { keyframesOfInput } from './export/copy.js';

/// A clip's keyframes, as timeline times, inside the part of its file it shows.
/// Empty for a clip with no picture, a generator, or a file whose keyframes
/// could not be read.
export function clipKeyframes(clip) {
    if (!clip || !hasPicture(clip) || isGenerator(clip) || !clip.input) return [];
    const list = keyframesOfInput(clip.input, -1);
    if (!list || !list.times || !list.times.length) return [];
    const from = clip.inPoint;
    const to = clip.inPoint + sourceSpan(clip);
    // The list counts from the stream's first packet and a clip's in-point from
    // the container's start; `offset` is the difference (`KeyframeList`).
    const shift = Number(list.offset) || 0;
    const out = [];
    for (const raw of list.times) {
        const k = raw + shift;
        if (k < from - 1e-6) continue;
        if (k > to + 1e-6) break;
        out.push(timelineTime(clip, k));
    }
    return out;
}

/// The nearest keyframe strictly before (`dir` < 0) or after (`dir` > 0) time
/// `t`, across every clip on the timeline — or across the selected clips, when
/// there is a selection, so a keyframe of a clip on another track does not get
/// in the way of the one being cut. Null when there is none that way.
export function stepKeyframe(t, dir) {
    const pool = project.selection.length ? project.selection : project.clips;
    let best = null;
    for (const clip of pool) {
        for (const k of clipKeyframes(clip)) {
            if (dir < 0 ? k < t - 1e-4 && (best === null || k > best)
                        : k > t + 1e-4 && (best === null || k < best)) best = k;
        }
    }
    return best;
}
