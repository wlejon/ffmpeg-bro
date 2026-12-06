// Reads a file so the timeline can show what is inside it: the sound as an
// envelope, the picture as a strip of frames. Both are decodes, which is why
// they happen here and not on the thread drawing the UI — a five-minute file is
// a third of a second of audio analysis and over a second of frame grabbing,
// and the player would sit frozen through all of it.
//
// bro.media is installed in worker realms for exactly this.
//
// **One job is one half of one span**, rather than one job being a whole clip.
// A clip read over a link is read a window at a time and the two halves are not
// the same size of job — the strip of a six-hour recording is twenty-four seeks
// and six seconds, the envelope of the same six hours is sixteen minutes of
// continuous decoding — so pairing them would make the cheap half wait for the
// expensive one every time. `ui/analysis.js` decides what to ask for; this
// answers exactly what was asked.
//
// Every reply carries the clip id, the half, the span and the token back,
// because by the time it lands the timeline may have moved on and the answer
// may be about a source the clip no longer reads.

/// The fewest pictures in one partial answer.
const CHUNK = 4;

/// The strip, posted a part at a time as it is read.
///
/// **A blank lane for twenty seconds is not an answer.** A hundred seeks into
/// a 1440p recording of an hour took over twenty seconds, and the whole strip
/// came back at once, so the clip sat as a plain blue bar until the last one
/// landed. Read in about six parts over the same span, the strip so far is
/// posted as each part is read (`done: false`, the span it covers so far —
/// `analysis.js` draws it like any strip, and each covers the one before), and
/// the final answer is the whole strip. The pictures are the ones one read
/// would have taken: the span is cut where its own spacing falls.
///
/// A whole-file read needs the file's length to cut, which the job carries; a
/// read with none to go on is one call, as it was.
function strip(job, opts) {
    const from = job.from || 0;
    const to = job.to > 0 ? job.to : (job.length || 0);
    const n = opts.count;
    if (!(to > from) || n <= CHUNK) return bro.media.thumbnails(job.path, opts);

    const step = (to - from) / n;
    // About six answers whatever the count, since each one is the whole strip
    // so far and a picture is sent again in every answer after its own.
    const size = Math.max(CHUNK, Math.ceil(n / 6));
    const parts = [];
    for (let i = 0; i < n; i += size) {
        const k = Math.min(size, n - i);
        const a = from + i * step, b = from + (i + k) * step;
        const t = bro.media.thumbnails(job.path, { ...opts, from: a, to: b, count: k });
        if (!t || !t.count) {
            // A window the file cannot be clamped to is the one-call case.
            if (!parts.length) return bro.media.thumbnails(job.path, opts);
            continue;
        }
        parts.push(t);
        // The strip so far, from the start: each answer covers the last, so
        // the timeline keeps one growing strip rather than a pile of pieces
        // (which it caps, dropping the oldest).
        if (i + k < n)
            postMessage({ clip: job.clip, half: job.half, token: job.token,
                          from, to: b, n: i + k, done: false, thumbs: join(parts) });
    }
    return join(parts);
}

/// Thumbnail strips of one height laid side by side as one.
function join(parts) {
    if (!parts.length) return null;
    if (parts.length === 1) return parts[0];
    const w = parts[0].width, h = parts[0].height;
    const usable = parts.filter((p) => p.width === w && p.height === h);
    const count = usable.reduce((s, p) => s + p.count, 0);
    const rowOut = w * count * 4;
    const data = new Uint8ClampedArray(rowOut * h);
    let x = 0;
    for (const p of usable) {
        const row = w * p.count * 4;
        const src = p.data;
        for (let y = 0; y < h; y++)
            data.set(src.subarray(y * row, (y + 1) * row), y * rowOut + x);
        x += row;
    }
    return {
        width: w, height: h, count, rotation: parts[0].rotation || 0,
        times: usable.flatMap((p) => Array.from(p.times)), data,
    };
}

onmessage = (e) => {
    const job = e.data || {};
    const reply = {
        clip: job.clip, half: job.half, token: job.token,
        from: job.from || 0, to: job.to || 0, n: job.n || 0, done: true,
    };
    if (!job.path) { reply.error = 'nothing to read'; postMessage(reply); return; }

    // `to` of zero is the whole file, which is what bro.media takes it to mean
    // as well — so the whole-file case is not a branch here, it is the absence
    // of two numbers.
    const opts = { from: job.from || 0, to: job.to || 0 };

    try {
        if (job.half === 'sound') {
            opts.buckets = job.n || 2048;
            reply.peaks = bro.media.peaks(job.path, opts);
        } else {
            opts.count = job.n || 24;
            opts.height = job.height || 96;
            reply.thumbs = strip(job, opts);
        }
    } catch (err) {
        reply.error = String((err && err.message) || err);
    }
    postMessage(reply);
};
