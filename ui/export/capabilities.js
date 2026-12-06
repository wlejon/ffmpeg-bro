// What this build can write, asked of libavcodec.
//
// Nothing here is a table of what encoders are like. Every answer comes from
// bro.ffmpeg, which got it from avcodec_get_supported_config, from the
// encoder's own AVOption table, or from avformat_query_codec — so the form
// drawn on top of this cannot offer a control the encoder does not have, and
// an ffmpeg upgrade changes the app without anyone editing it.

export const videoEncoders = () => (bro.ffmpeg.encoders || []);
export const audioEncoders = () => (bro.ffmpeg.audioEncoders || []);

export function encoderInfo(id) {
    return videoEncoders().find((e) => e.id === id) || null;
}

export function audioInfo(id) {
    return audioEncoders().find((e) => e.id === id) || null;
}

// ── the muxers ─────────────────────────────────────────────────────────────
//
// Every one this build links, which is a hundred and eighty of them. This used
// to be four extensions written down in C++, and the whole of MPEG-TS, MXF,
// AVI, FLV, GIF, image2, WAV and ADTS was compiled into the binary and
// unreachable because of it.
//
// **A muxer is identified by its name, not by an extension.** `-f matroska` is
// what ffmpeg is told, nothing in libavformat is called "mkv", forty-seven of
// them have no extension at all, and several share one. So `settings.container`
// holds a muxer name and the extension is a *consequence* — what to call the
// file — which is what `extOf` below is for.

export const muxers = () => (bro.ffmpeg.muxers || []);

export function muxerInfo(name) {
    return muxers().find((m) => m.name === name) || muxers()[0] || null;
}

/// Strictly: is there one of these? `muxerInfo` falls back to the first entry
/// so that everything drawing a form has something to draw, which is the wrong
/// answer for the one caller that is asking whether a stored name still means
/// anything.
export const hasMuxer = (name) => muxers().some((m) => m.name === name);

/// The muxer libavformat would pick for a filename ending in this. Used for
/// exactly one thing: a setting stored back when the container was an
/// extension, where "mkv" has to become "matroska" or nothing will be found.
export function muxerForExtension(ext) {
    const want = String(ext || '').toLowerCase().replace(/^\./, '');
    if (!want) return '';
    const m = muxers().find((x) => x.extensions.indexOf(want) >= 0);
    return m ? m.name : '';
}

/// What a file written by this muxer should be called. Empty for the muxers
/// that write to a socket or a device and have no file to name.
export function extOf(name) {
    const m = muxerInfo(name);
    return (m && m.ext) || '';
}

/// One muxer's own options, cached per muxer — `movflags`, `mpegts_service_id`,
/// `hls_time`. Asked one at a time for the same reason a filter's are: there
/// are a hundred and eighty tables and a form only ever shows one.
const formatOptionCache = new Map();

export function formatOptionsOf(name) {
    if (!name) return [];
    if (!formatOptionCache.has(name)) {
        try {
            formatOptionCache.set(name, bro.ffmpeg.muxerOptions(name) || []);
        } catch (e) {
            formatOptionCache.set(name, []);
        }
    }
    return formatOptionCache.get(name);
}

/// Every flag libavformat can put on a stream. Its list, not one written here,
/// which is the same argument as the option tables: a copy would be a copy of
/// what ffmpeg had on the day it was typed.
export const dispositions = () => (bro.ffmpeg.dispositions || []);

// The fourccs a muxer will take for a codec, cached per pair. Asked once per
// (container, codec) rather than per redraw: the Write stage rebuilds its rows
// on every keystroke in a language field, and each row wants this.
//
// The first argument is the muxer's *name* — what `-f` takes — and not an
// extension: a fourcc is a container's vocabulary, and nothing in libavformat
// answers to "mkv". Every caller passes `settings.container`.
//
// The cache key joins the two with `\x00` because that is the one character a
// muxer name and a codec name cannot contain, so no pair can collide with
// another. Written as an escape and not as the byte itself: a literal NUL in a
// source file makes git treat the whole file as binary — it stops diffing, stops
// normalising line endings, and ripgrep skips it — which cost one audit sweep.
const tagCache = new Map();

export function codecTags(container, codec) {
    if (!container || !codec) return [];
    const key = `${container}\x00${codec}`;
    if (!tagCache.has(key)) {
        try {
            tagCache.set(key, bro.ffmpeg.codecTags(container, codec) || []);
        } catch (e) {
            tagCache.set(key, []);
        }
    }
    return tagCache.get(key);
}

// bro.ffmpeg.encoderOptions() reads the encoder's AVOption table. Cached per
// encoder because x265 has some eighty options and the form redraws on every
// keystroke in the search box.
const optionCache = new Map();

export function optionsOf(codec) {
    if (!codec) return [];
    if (!optionCache.has(codec)) {
        try {
            optionCache.set(codec, bro.ffmpeg.encoderOptions(codec) || []);
        } catch (e) {
            optionCache.set(codec, []);
        }
    }
    return optionCache.get(codec);
}

function optionNamed(codec, name) {
    return optionsOf(codec).find((o) => o.name === name) || null;
}

export const hasOpt = (codec, name) => optionNamed(codec, name) !== null;

/// The rate-control modes this encoder can actually be put into. Asked of the
/// options rather than assumed from the name: nvenc has no crf but has cq,
/// ProRes has neither, and offering a control that does nothing is worse than
/// offering none.
export function rateModes(codec) {
    const modes = [];
    if (hasOpt(codec, 'crf') || hasOpt(codec, 'cq') || hasOpt(codec, 'qp') ||
        takesGlobalQuality(codec))
        modes.push('quality');
    modes.push('bitrate');
    // Two passes at that same target, which is the same *decision* — spend this
    // many bits — taken twice, and so a mode of this control rather than a
    // switch beside it. A separate checkbox would let somebody ask for two
    // passes of constant quality, which is two runs of an encoder that had
    // nothing to learn from the first.
    //
    // Not for a hardware encoder: videotoolbox, nvenc, vaapi, qsv and amf never
    // read `-pass` or `-passlogfile`, so the first pass is a whole encode thrown
    // away and the second is the one-pass bitrate it would have been anyway.
    const info = encoderInfo(codec);
    if (!(info && info.hardware)) modes.push('twopass');
    if (hasOpt(codec, 'maxrate') || hasOpt(codec, 'rc')) modes.push('constrained');
    if (info && info.lossless &&
        (hasOpt(codec, 'lossless') || hasOpt(codec, 'crf') || hasOpt(codec, 'qp')))
        modes.push('lossless');
    return modes;
}

/// VideoToolbox's H.264 and HEVC on Apple Silicon: constant quality is
/// `global_quality` on a 0–100 scale, higher better, kept in
/// `settings.hwQuality`. The host says which encoders, because vtenc honours it
/// on one architecture and refuses it on the other.
export function takesGlobalQuality(codec) {
    const info = encoderInfo(codec);
    return !!(info && info.globalQuality);
}

/// Which setting the quality slider holds for this encoder.
export const qualityKey = (codec) => (takesGlobalQuality(codec) ? 'hwQuality' : 'quality');

export function qualityRange(codec) {
    if (takesGlobalQuality(codec)) return { min: 1, max: 100, higherIsBetter: true };
    const info = encoderInfo(codec);
    if (hasOpt(codec, 'crf') && info) return { min: info.crfMin, max: info.crfMax };
    const cq = optionNamed(codec, 'cq') || optionNamed(codec, 'qp');
    if (cq && cq.hasRange) return { min: Math.max(0, cq.min), max: Math.min(63, cq.max) };
    return { min: 0, max: 51 };
}
