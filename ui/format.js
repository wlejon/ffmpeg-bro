// Turning numbers into the strings an edit suite shows.

export function pad(n) { return String(n).padStart(2, '0'); }

export function clock(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    const s = Math.floor(seconds);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/// `clock()` with tenths, for a field somebody types a time into.
export function clockTenths(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    const tenths = Math.round(seconds * 10);
    return `${clock(Math.floor(tenths / 10))}.${tenths % 10}`;
}

/// A time as somebody types it: `1:02:03.5`, `43:10`, `90` or `90.5` (plain
/// seconds). NaN for anything else.
export function parseClock(text) {
    const s = String(text).trim();
    if (!/^\d+(\.\d*)?$|^\d+(:\d{1,2})+(\.\d*)?$/.test(s)) return NaN;
    return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

// HH:MM:SS:FF — the frame-count form, so a frame step is visibly one unit.
export function timecode(seconds, fps) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    if (!fps || !isFinite(fps)) fps = 25;
    const total = Math.floor(seconds);
    const frames = Math.floor((seconds - total) * fps);
    return `${clock(total)}:${pad(Math.min(frames, Math.ceil(fps) - 1))}`;
}

// A ruler label: drop the hours until there are some, and show tenths once
// the zoom is deep enough that whole seconds all read the same.
export function rulerLabel(seconds, spanSec) {
    const neg = seconds < 0;
    const t = Math.abs(seconds);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    // Sub-second digits only once whole seconds would all read the same:
    // "0:02.0" everywhere is noise when the window is half a minute wide.
    const fine = spanSec < 2 ? 2 : spanSec < 12 ? 1 : 0;
    const sub = fine ? s.toFixed(fine) : pad(Math.floor(s));
    const lead = fine && s < 10 ? '0' : '';
    const body = h > 0 ? `${h}:${pad(m)}:${lead}${sub}` : `${m}:${lead}${sub}`;
    return (neg ? '-' : '') + body;
}

// How long something took, rather than where it is on a timeline. clock() is
// the wrong shape for this: a render that took a quarter of a second reads as
// "00:00:00", which looks like it did not run.
export function elapsed(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    if (seconds < 10) return seconds.toFixed(1) + ' s';
    if (seconds < 60) return Math.round(seconds) + ' s';
    return clock(seconds);
}

export function kbps(bits) { return Math.round(bits / 1000) + ' kbps'; }

export function bytes(n) {
    if (!n) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return n.toFixed(i ? 1 : 0) + ' ' + units[i];
}

export function basename(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i >= 0 ? p.slice(i + 1) : p;
}

/// The folder a path is in ('' for a bare name). The root stays the root.
export function dirname(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i > 0 ? p.slice(0, i) : i === 0 ? p.slice(0, 1) : '';
}

/// A local path as a `file:` URL, each segment percent-encoded so a space or a
/// `#` in a name stays part of it; a Windows drive path gets the third slash.
export function fileUrl(p) {
    const parts = String(p).replace(/\\/g, '/').split('/').map((s, i) =>
        (i === 0 && /^[A-Za-z]:$/.test(s)) ? s : encodeURIComponent(s));
    const path = parts.join('/');
    return 'file://' + (path.startsWith('/') ? '' : '/') + path;
}

/// The scheme a URL names, in lower case, or '' for a plain path.
///
/// **The run before the colon has to be longer than one character**, because a
/// Windows drive letter is a colon in a path and not a scheme: `C://media/x.mp4`
/// is a file and `c` is not a protocol. There were two copies of this, one with
/// that guard and one without, so the same string was a stream at one end of the
/// application and a path at the other — the reading end drew "Protocol: c ·
/// not in this build" for an ordinary path.
///
/// This is the same rule `isLocalPath` applies in `export_writer.cpp`, and it
/// has to stay the same rule: that function decides whether the render stats a
/// file or reports what it sent, and a screen that disagreed with it would say
/// there is nothing to open about a file sitting on the disk.
///
/// It answers `file` for `file://` rather than deciding what that means. Both
/// callers then say so themselves, because "a `file:` URL is the long way of
/// writing a path" is a policy and not a parse.
export function urlScheme(path) {
    const m = /^([A-Za-z][A-Za-z0-9+.-]+):\/\//.exec(String(path || ''));
    return m ? m[1].toLowerCase() : '';
}

/// One argument of a command line, quoted for a shell — and only when it needs
/// to be, because a command full of quotes that do nothing is harder to read
/// and the whole point of printing one is that it is read.
///
/// Here rather than in `command.js` because there are two command bars: the
/// render's and the capture's, and `capture.js` cannot import from `command.js`
/// since `command.js` already imports `commandParts` from it. Two byte-identical
/// copies is what that produced, and the failure they would come to is the one
/// this application can least afford — a printed command that cannot be pasted
/// and run, differing from the one beside it by which characters somebody
/// remembered to escape.
export function shellArg(v) {
    const s = String(v);
    return /[\s"'\\$`&|;<>(){}[\]*?!#~]/.test(s) ? `"${s.replace(/(["\\$`])/g, '\\$1')}"` : s;
}
