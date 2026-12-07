// The name of a cut file, and the way back from one.
//
// supercut copies each moment it is asked for out of the recording into a file
// of its own under `build/cuts/`, named after the recording and the window —
// `vids-output-1024.583-1050.440.mkv` is 1024.583 s to 1050.440 s of
// `vids/output.mov`. A document made of a VOD is dozens of those, and the
// Sources stage reads the names back to say "these 75 inputs are pieces of one
// recording" rather than list 75 timestamps.
//
// One module for both directions, so the parser cannot drift from the names.

/// The stem a recording's cuts are named after: its folder and its name, so two
/// `output.mov`s in different folders do not share cut files.
export function cutStem(path) {
    return String(path).replace(/\\/g, '/').split('/')
                       .filter((p) => p && p !== '.').slice(-2)
                       .join('-').replace(/\.[^.]*$/, '')
                       .replace(/[^A-Za-z0-9_-]+/g, '_');
}

/// A name that is the same every time the same window of the same recording is
/// asked for, so adding a moment twice writes one file and the second press
/// finds it already there.
export function cutName(path, from, to) {
    return `${cutStem(path)}-${from.toFixed(3)}-${to.toFixed(3)}.mkv`;
}

/// `{ stem, from, to }` for a name `cutName` wrote, else null. The times are
/// written with three decimals, which is what tells a cut's name from a file
/// that only happens to end in numbers.
export function parseCutName(name) {
    const m = /^(.+)-(\d+\.\d{3})-(\d+\.\d{3})\.mkv$/.exec(String(name || ''));
    if (!m) return null;
    const from = Number(m[2]), to = Number(m[3]);
    if (!(to > from)) return null;
    return { stem: m[1], from, to };
}
