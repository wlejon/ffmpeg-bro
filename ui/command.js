// What is about to happen, in ffmpeg's own words: the render as an ffmpeg
// command line, complete enough to be taken somewhere else and run. It is not
// on screen — at a few dozen clips it was thousands of characters nobody read —
// and `currentCommand()` builds it when asked.
//
// **It is two kinds of statement.** Everything
// past the compositor is *exact*: those keys are literally what
// `av_opt_set(ctx, k, v, AV_OPT_SEARCH_CHILDREN)` is called with, which is the
// same path the ffmpeg CLI uses for its own `-key value` arguments. The
// composition is *equivalent*: ffmpeg_export.cpp decodes into an RGBA canvas
// and composites there rather than building a filter graph, so the graph shown
// is a translation — see ui/filtergraph.js, which says how good a one and how
// that was measured. Printing them in one undifferentiated colour would be a
// lie of exactly the kind this screen exists to stop.
//
// Three things reach the encoder that are *not* in `videoOptions()`, and every
// one of them changes the picture. They are named fields on the spec that the
// renderer turns into settings of its own, so a command built only from the
// option bag would be quietly incomplete — which is worse than obviously so:
//
//   - the colour tags and the conversion into them (worth ~13 dB, measured);
//   - the keyframe interval, which defaults to two seconds of frames here and
//     to 250 in x264;
//   - the scaler, which is a flag and not an option.

import { project } from './project.js';
import { shellArg as arg } from './format.js';
import { filtergraph, outputColor } from './filtergraph.js';
import { settings, outputExt } from './export/state.js';
import { freshSpec, specSources } from './export/spec.js';
import { parseCopy, clockShift } from './export/copy.js';
import { parseDecode, defaultSubtitleCodec } from './export/subtitles.js';
import { parsePad } from './export/pads.js';
import { escapeDictArg } from './export/destination.js';
import { current as overlayState } from './graph/overlay.js';
import { commandParts as captureParts } from './capture.js';
import { currentStage } from './shell.js';

// The video options that an audio encoder also has, and so the ones that have
// to say which stream they are for. Unqualified, `-b 8000k` in a command line
// means every stream — and a command whose audio bitrate depends on ffmpeg
// reading `-b` before `-b:a` is not one worth handing to anybody. The renderer
// has no such ambiguity, since it calls av_opt_set on one context at a time,
// which is why this belongs here and not in the option bag.
const PER_STREAM = new Set(['b', 'maxrate', 'bufsize', 'q', 'qscale', 'profile', 'level']);

/// The stream specifier one output stream is addressed by: `v`, or `v:1` once
/// there is more than one of that kind.
///
/// Indexed only when it has to be. `-c:v libx264` is what everybody writes and
/// what everybody reads, and a bar that printed `-c:v:0` for the file that is a
/// picture and a soundtrack would be paying for the four-track case on every
/// render. With two audio streams the index is not decoration: unqualified,
/// `-metadata:s:a language=fra` claims both of them.
const sel = (kind, idx, count) => (count > 1 ? `${kind}:${idx}` : kind);

/// A key for one stream. Some options belong to every stream unless they say
/// otherwise — `-b 8000k` in a command line means the audio too — so those
/// carry the specifier even when there is only one stream to carry it.
function keyFor(name, kind, idx, count) {
    if (count > 1) return `${name}:${sel(kind, idx, count)}`;
    return PER_STREAM.has(name) ? `${name}:${kind}` : name;
}

/// `-metadata:s:v:0 title=…`, `-disposition:a:1 +forced`, `-tag:v hvc1`.
///
/// Everything a stream is told that is not its bitstream. Printed here because
/// it reaches the muxer: the whole claim of this bar is that nothing does so
/// silently, and a language written into a file by a form nobody can see the
/// command for is exactly the thing this application exists to stop.
function describe(out, s, kind, idx, count) {
    const at = sel(kind, idx, count);
    const meta = s.metadata || {};
    if (s.language) out.push(`-metadata:s:${at}`, arg(`language=${s.language}`));
    for (const k of Object.keys(meta))
        if (meta[k] !== '' && meta[k] !== undefined)
            out.push(`-metadata:s:${at}`, arg(`${k}=${meta[k]}`));
    if (s.disposition) out.push(`-disposition:${at}`, arg(s.disposition));
    if (s.tag) out.push(`-tag:${at}`, arg(s.tag));
}

/// `-bsf:v h264_mp4toannexb,dump_extra=freq=k`.
///
/// One argument for the whole chain, comma-separated in the order it runs, with
/// each filter's own options after an `=` and separated by `:` — which is
/// libavcodec's `av_bsf_list_parse_str` syntax and therefore what the renderer
/// builds by hand out of the same list. Printed as one argument because that is
/// what it is: `-bsf:v a -bsf:v b` on a command line is not two filters, it is
/// the second one overriding the first.
function bsfArgs(out, s, kind, idx, count) {
    const chain = (s.bsf || []).filter((b) => b.name);
    if (!chain.length) return;
    const text = chain.map((b) => {
        const opts = Object.keys(b.options || {})
            .filter((k) => b.options[k] !== '' && b.options[k] !== undefined)
            .map((k) => `${k}=${b.options[k]}`);
        return opts.length ? `${b.name}=${opts.join(':')}` : b.name;
    }).join(',');
    out.push(`-bsf:${sel(kind, idx, count)}`, arg(text));
}

/// Everything the encoder is told, as `-key value` pairs. Assembled from the
/// spec rather than from the option bag alone, because the bag is not the whole
/// of what the encoder ends up configured with — the named fields below are
/// settings of the renderer's own, and a command missing them describes a
/// different file from the one about to be written.
/// The input `-ss` a graph input whose window begins at `from` is printed with:
/// `SEEK_LEAD` early (see `parts()`), and none in the first `SEEK_LEAD` seconds.
const SEEK_LEAD = 10;
export function inputSeek(from) {
    const f = Number(from) || 0;
    return f > SEEK_LEAD ? f - SEEK_LEAD : 0;
}

export function parts() {
    // One derivation for this whole invocation. `warnings()` opens its own for
    // the same reason: a memo that lived past a synchronous answer would have
    // to know about every place a setting is written.
    const spec = freshSpec();
    const codec = spec.videoCodec;
    const g = filtergraph(spec, specSources(), { overlay: overlayState() });
    const colour = outputColor(spec);

    /// The graph a pass prints, which for a version is not the render's.
    ///
    /// **Only the chains differ, and that is a fact rather than an economy.** A
    /// version is the same edit at another size: the same clips out of the same
    /// `-i`s, so the same input list, the same numbering and the same output
    /// labels — everything the `-map`s are planned against. What changes is
    /// what the chains scale *to*, which is inside the `-filter_complex`
    /// argument and nowhere else.
    ///
    /// Derived here rather than carried on the pass because `derive.js` is a
    /// pure function of a spec: given the same size and the same rectangles it
    /// cannot come to a different graph from the one `buildSpec` attached, and
    /// a printed string that was handed over instead of worked out is the one
    /// thing this bar exists not to be.
    const graphOf = (pass) => {
        if (!pass || !pass.clips || !pass.clips.length) return g;
        return filtergraph(Object.assign({}, spec, {
            width: pass.width || spec.width,
            height: pass.height || spec.height,
            clips: pass.clips,
        }), specSources(), { overlay: overlayState() });
    };

    const pre = ['ffmpeg'];
    if (settings.scaler && settings.scaler !== 'bicubic')
        pre.push('-sws_flags', settings.scaler);
    // `-filter_hw_device`, which is a *global* option in ffmpeg's grammar and
    // is therefore here rather than in front of an `-i` or after the graph.
    // `hwupload` takes no argument that could name a device and reads this
    // instead, so a command that left it out would parse and then refuse with
    // "A hardware device reference is required to upload frames to".
    if (spec.filterHwDevice)
        pre.push('-filter_hw_device', spec.filterHwDevice +
                 (spec.filterHwDeviceIndex ? ':' + spec.filterHwDeviceIndex : ''));

    // Which `-i`s a copied stream needs, and where they land in the printed
    // numbering.
    //
    // **A `-map` counts input files on the command line**, and the graph's own
    // `[0:v]` counts the same list — so a copy has to be printed as one of these
    // inputs and know its own index, not the index it happens to have in the
    // document. Graph inputs first, because their labels are already written
    // against that order; a copied input that is not among them is appended and
    // takes the next number. A copy of a file the graph is also reading is one
    // `-i` and not two, which is the same rule the renderer follows: one input,
    // one demuxer, one seek.
    // A converted subtitle track reads an input too — `-map 1:0 -c:s mov_text`
    // — so it needs an `-i` and an index for exactly the same reason a copy
    // does. One list, because "which streams read a file directly" is one
    // question and two lists would be two answers to it.
    const copies = (spec.streams || [])
        .map((s) => ({ s, at: parseCopy(s.source) || parseDecode(s.source),
                       copied: !!parseCopy(s.source) }))
        .filter((c) => c.at);
    const order = g.ok ? (g.inputRefs || []).slice() : [];
    const printedPath = g.ok ? g.inputs.slice() : [];
    for (const c of copies) {
        if (order.indexOf(c.at.input) >= 0) continue;
        const src = (spec.inputs || [])[c.at.input];
        order.push(c.at.input);
        printedPath.push(src ? src.path : '');
    }
    // What each printed input has to seek to, when a copy is what reads it.
    // `-ss` before the `-i` is an *input* seek: the demuxer jumps to the
    // keyframe at or before it, which is exactly what a copy can do and is why
    // a lossless cut is instant. The same word after the `-i` is an output seek
    // — every packet read from the start of the file and then thrown away —
    // which is slower and, with `-c copy`, starts the file on a frame nothing
    // can decode.
    //
    // **On the input's clock, which is the one `-ss` counts on.** A copied
    // video row's numbers count from its stream's first packet (`clockShift`,
    // `export/copy.js`); printed as they are, a TS's copy seeked a tenth of a
    // second before its keyframe and the command began a whole GOP early.
    const copySeek = new Map();
    for (const c of copies) {
        const cur = copySeek.get(c.at.input) || { ss: Infinity, to: 0 };
        const shift = c.copied ? clockShift(c.s, c.s.copyFrom) : 0;
        cur.ss = Math.min(cur.ss, Math.max(0, (Number(c.s.copyFrom) || 0) + shift));
        cur.to = Number(c.s.copyTo) > 0 ? Math.max(cur.to, Number(c.s.copyTo) + shift) : cur.to;
        copySeek.set(c.at.input, cur);
    }

    // Each `-i` with what belongs *in front of* it. That order is most of what
    // makes a printed command runnable: `-f`, the demuxer's options, `-ss`,
    // `-to` and `-itsoffset` are input options, and the same words after the
    // `-i` are output options meaning something else entirely — `-ss` after it
    // seeks the *output*, and a command that put them there would produce a
    // different file while looking almost right.
    // Where each graph input's window begins, as an input `-ss`. **Without it a
    // clip an hour into a recording decodes the hour first**, which the renderer
    // stopped doing long ago (`ExportGraphInput::from`). `trim` in the graph
    // matches on the file's own clock, so the seek has to leave that clock
    // alone: `-copyts` keeps the timestamps a seek would otherwise restart at
    // zero, and `-start_at_zero` keeps the one shift ffmpeg makes without a
    // seek — the file's start time — so every `trim` means what it meant with
    // no `-ss` at all. Both are global, and `-copyts` would carry a copied
    // stream's file timestamps into the output too, so a command that copies
    // anything decodes from the start as before; so does an input with a
    // window or a loop of its own, whose clock the graph is not measured on.
    //
    // **Ten seconds early.** A file with no index — MPEG-TS, which is what a
    // broadcast recording is — seeks to the packet before the time, not to a
    // keyframe, and every picture until the next keyframe is lost: a clip 5 s
    // in came out a second short. Starting a GOP's worth before the window
    // decodes clean into it, and `trim` cuts where it always did. So a window
    // in the first ten seconds is not seeked at all, which costs nothing.
    const graphSeek = (i) => {
        if (!g.ok || copies.length || i >= (g.inputs || []).length) return 0;
        const src = (spec.inputs || [])[order[i]];
        if (src && (src.ss || src.to || src.itsoffset || src.streamLoop)) return 0;
        return inputSeek((g.inputFrom || [])[i] || 0);
    };
    if (printedPath.some((p, i) => graphSeek(i) > 0)) pre.push('-copyts', '-start_at_zero');

    const inputs = [];
    {
        printedPath.forEach((p, i) => {
            const which = order[i];
            const src = (spec.inputs || [])[which];
            const seek = copySeek.get(which);
            const from = graphSeek(i);
            if (from > 0) inputs.push('-ss', String(Number(from.toFixed(3))));
            if (src) {
                // First of the input options, because it is the one that says
                // there is more of this input than the file has in it. The
                // rest — `-framerate`, `-start_number`, `-loop`, `-safe` —
                // arrive through the option bag below, since every one of them
                // is a demuxer option and travels the way `-probesize` does.
                if (src.streamLoop) inputs.push('-stream_loop', String(src.streamLoop));
                if (src.format) inputs.push('-f', arg(src.format));
                // Where this input's pictures are decoded, and whether they
                // come back down. In front of the `-i` like everything else
                // here, and for the same reason: they configure the decoder
                // this input's packets go through, and there is no such thing
                // as choosing that afterwards. `-hwaccel_output_format` is the
                // one that changes what the *graph* is handed, so a command
                // that printed it in the wrong place would run and produce
                // something else.
                if (src.hwaccel) inputs.push('-hwaccel', arg(src.hwaccel));
                if (src.hwaccelDevice)
                    inputs.push('-hwaccel_device', arg(src.hwaccelDevice));
                if (src.hwaccelOutputFormat)
                    inputs.push('-hwaccel_output_format', arg(src.hwaccelOutputFormat));
                for (const k of Object.keys(src.options || {}))
                    if (src.options[k] !== '' && src.options[k] !== undefined)
                        inputs.push(`-${k}`, arg(src.options[k]));
                // The decoders reading this input, and so also in front of the
                // `-i`: `-skip_frame` after it would be an output option that
                // means nothing. A different bag from the demuxer's above
                // because they are different objects with different tables,
                // printed together because that is where ffmpeg wants both.
                for (const k of Object.keys(src.decoderOptions || {}))
                    if (src.decoderOptions[k] !== '' && src.decoderOptions[k] !== undefined)
                        inputs.push(`-${k}`, arg(src.decoderOptions[k]));
                // The input's own window, and then the copy's on top of it. A
                // copy's `copyFrom` is measured on the input's clock — after
                // its `-ss` — and a command line has only one `-ss` per input,
                // so the two are added. Both are input options and both have to
                // stay in front of the `-i`: after it, `-ss` would read the
                // whole file and throw the front away, and the copy would begin
                // on a frame with no keyframe behind it.
                const ss = (src.ss || 0) + (seek && isFinite(seek.ss) ? seek.ss : 0);
                const to = seek && seek.to > 0 ? (src.ss || 0) + seek.to : (src.to || 0);
                if (ss) inputs.push('-ss', String(Number(ss.toFixed(3))));
                if (to) inputs.push('-to', String(Number(to.toFixed(3))));
                if (src.itsoffset) inputs.push('-itsoffset', String(src.itsoffset));
            }
            inputs.push('-i', arg(p));
        });
    }
    /// Where a printed `-i` sits in the command's own numbering.
    const printedIndex = (specIndex) => order.indexOf(specIndex);

    // What the file is made of, in the order the muxer will number it. The
    // spec's list is authoritative — it is what `render.start` is handed — so
    // the command is written from it rather than from the settings the list was
    // built out of, and the two cannot come to describe different files.
    const streams = spec.streams && spec.streams.length ? spec.streams : [];
    const nVideo = streams.filter((s) => s.kind === 'video').length;
    const nAudio = streams.filter((s) => s.kind === 'audio').length;
    const nSub = streams.filter((s) => s.kind === 'subtitle').length;
    const nData = streams.filter((s) => s.kind === 'data').length;

    // Whether anything maps the graph at all. A rewrap maps input pads and
    // nothing else, so printing a `-filter_complex` beside it would be printing
    // a composition nothing reads — a command that is longer, slower and
    // describes work the render is not doing.
    const graphUsed = g.ok && streams.some(
        (s) => !parseCopy(s.source) && (s.kind === 'video' || s.kind === 'audio'));
    // `-sn` for the same reason `-vn` and `-an` are printed: a command that
    // says nothing about subtitles lets ffmpeg's own stream selection put one
    // in, and an mp4 built from a source that had a text track would come out
    // with a track this render did not write.
    //
    // **There is deliberately no `-dn` beside them.** ffmpeg's automatic
    // selection picks one video, one audio and one subtitle stream and never a
    // data one, so a render with no data row is already a file with no data
    // track in it. Printed anyway it would read as this application turning
    // something off, which is the opposite of what happens: a telemetry track
    // is carried only because a row on the list says to.
    const noSubs = nSub === 0;

    // The output half, once per pass.
    //
    // **A two-pass render is two invocations and this prints two.** ffmpeg has
    // no way to say it in one, and the halves genuinely differ — the first
    // writes statistics through `-f null -` and keeps no file, the second reads
    // them and writes the output — so folding them into one line would print a
    // command that produces a different result from the render.
    const tail = (pass) => {
    const out = [];
    // One `-map` per stream, which is what a stream list *is* in ffmpeg's
    // terms. Two video streams of the same pad is a legitimate thing to want —
    // one h264 for compatibility, one HEVC for size — and it is the same label
    // mapped twice.
    //
    // A copied stream maps an *input pad* rather than a filtergraph label —
    // `-map 0:1` — and the number is the printed input's, which is why the
    // `-i`s were planned before this. Everything else maps the graph's output.
    for (const s of streams) {
        const at = parseCopy(s.source) || parseDecode(s.source);
        if (at) {
            const n = printedIndex(at.input);
            if (n >= 0) out.push('-map', `${n}:${at.stream}`);
            continue;
        }
        if (!g.ok) continue;
        // A pad of the graph, named by whoever placed the output it leaves by.
        // It reads no input directly, so nothing about the plan above changes:
        // the label is produced by a chain in the `-filter_complex` that is
        // already being printed.
        const pad = parsePad(s.source);
        if (pad) { out.push('-map', arg(`[${pad}]`)); continue; }
        if (s.kind === 'video' && g.video) out.push('-map', arg(g.video));
        else if (s.kind === 'audio' && g.audio) out.push('-map', arg(g.audio));
    }
    if (noSubs) out.push('-sn');
    if (!nVideo) out.push('-vn');
    // A soundtrack can now arrive three ways, and `-an` has to answer for all
    // three: the mix, a copied track, and a pad of the graph. Left out, a render
    // whose only sound is a `sine` on a named output printed `-map "[bed]"` and
    // `-an` in the same command.
    const padAudio = streams.some((s) => s.kind === 'audio' && parsePad(s.source));
    if (!nAudio || (!copies.some((c) => c.s.kind === 'audio') && !padAudio &&
                    (!g.ok || !g.audio)))
        out.push('-an');

    let vi = 0, ai = 0, ti = 0, si = 0, di = 0;
    for (const s of streams) {
        // A subtitle stream, either way it is read. `-c:s copy` carries the
        // packets and `-c:s mov_text` decodes and writes them again, and the
        // `-map` above is the same line for both — which is exactly the
        // distinction ffmpeg's own command line draws and the reason this is
        // one branch rather than two.
        if (s.kind === 'subtitle') {
            const idx = si++;
            out.push(`-c:${sel('s', idx, nSub)}`,
                     parseCopy(s.source) ? 'copy'
                                         : (s.codec || defaultSubtitleCodec(settings.container)));
            bsfArgs(out, s, 's', idx, nSub);
            describe(out, s, 's', idx, nSub);
            continue;
        }
        // `-c:v copy` and nothing else. Not one of the encoder options below
        // applies — there is no encoder — and printing a `-crf` beside a
        // `copy` would be printing a command that means something different
        // from the render.
        const at = parseCopy(s.source);
        if (at) {
            // `d` is a stream specifier like any other, and a data stream is
            // the one kind that can only ever appear here: there is no encoder
            // to print an alternative branch for.
            const kind = s.kind === 'audio' ? 'a' : s.kind === 'data' ? 'd' : 'v';
            const n = kind === 'a' ? nAudio : kind === 'd' ? nData : nVideo;
            const idx = kind === 'a' ? ai++ : kind === 'd' ? di++ : vi++;
            out.push(`-c:${sel(kind, idx, n)}`, 'copy');
            bsfArgs(out, s, kind, idx, n);
            describe(out, s, kind, idx, n);
            continue;
        }
        if (s.kind === 'attachment') {
            // `-attach` is an output option, and the mimetype rides on the
            // attachment's own stream index — `t` counts attachments, not
            // streams, exactly as `v` counts video.
            out.push('-attach', arg(s.path));
            if (s.mimeType) out.push(`-metadata:s:t:${ti}`, arg(`mimetype=${s.mimeType}`));
            ti++;
            continue;
        }
        if (s.kind === 'video') {
            const idx = vi++;
            out.push(`-c:${sel('v', idx, nVideo)}`, s.codec || codec);
            const v = Object.assign({}, s.options, (pass && pass.videoOptions) || {});
            for (const k of Object.keys(v)) out.push(`-${keyFor(k, 'v', idx, nVideo)}`, arg(v[k]));
            if (settings.pixelFormat)
                out.push(`-pix_fmt:${sel('v', idx, nVideo)}`, settings.pixelFormat);
            // The renderer sets a two-second GOP unless told otherwise; x264
            // left alone uses 250 frames. A command without this writes a
            // differently-keyframed file from the one the preview measured.
            if (v.g === undefined)
                out.push(`-${keyFor('g', 'v', idx, nVideo)}`,
                         String(Math.max(1, Math.round((spec.fps || 30) * 2))));
            out.push('-colorspace', colour.matrix,
                     '-color_primaries', colour.primaries,
                     '-color_trc', colour.transfer,
                     '-color_range', colour.range);
            // Everything else the video stream is told that is not an encoder
            // option, and so not in the bag above. Each of these is a decision
            // the writer takes on its own account, which is exactly why a
            // command built from the option bag alone would be incomplete.
            if (spec.forceKeyFrames)
                out.push(`-force_key_frames:${sel('v', idx, nVideo)}`, arg(spec.forceKeyFrames));
            if (spec.fieldOrder) {
                out.push(`-flags:${sel('v', idx, nVideo)}`, '+ildct+ilme');
                out.push(`-field_order:${sel('v', idx, nVideo)}`, spec.fieldOrder);
            }
            if (spec.threads) out.push(`-threads:${sel('v', idx, nVideo)}`, String(spec.threads));
            if (spec.threadType)
                out.push(`-thread_type:${sel('v', idx, nVideo)}`, spec.threadType);
            // **Which walk this render is, and `-r` beside it where it is the
            // fixed one.** `cfr` is the range walked at the output rate with each
            // frame stamped by its number, and ffmpeg needs to be told what rate
            // that is or it takes the filter output's — which for a graph with an
            // `fps` in it is a different number and therefore a different file.
            // `vfr` keeps the graph's own frame times, so naming a rate is
            // precisely what must not be printed. `spec.fpsMode` rather than the
            // setting, because a render that composites is `cfr` whatever the
            // setting says: one home, in `effectiveFpsMode()`.
            if (spec.fpsMode === 'vfr') {
                out.push(`-fps_mode:${sel('v', idx, nVideo)}`, 'vfr');
            } else {
                out.push(`-r:${sel('v', idx, nVideo)}`, String(spec.fps || 30));
                out.push(`-fps_mode:${sel('v', idx, nVideo)}`, 'cfr');
            }
            bsfArgs(out, s, 'v', idx, nVideo);
            describe(out, s, 'v', idx, nVideo);
            continue;
        }
        // The mix, or a pad of the graph. Either way there is an encoder and it
        // has to be named; what there has to be is a graph for it to read.
        if (!g.ok || (!g.audio && !parsePad(s.source))) continue;
        const idx = ai++;
        out.push(`-c:${sel('a', idx, nAudio)}`, s.codec || spec.audioCodec);
        const a = s.options || {};
        for (const k of Object.keys(a)) out.push(`-${k}:${sel('a', idx, nAudio)}`, arg(a[k]));
        if (spec.sampleRate) out.push(`-ar:${sel('a', idx, nAudio)}`, String(spec.sampleRate));
        if (spec.channels) out.push(`-ac:${sel('a', idx, nAudio)}`, String(spec.channels));
        bsfArgs(out, s, 'a', idx, nAudio);
        describe(out, s, 'a', idx, nAudio);
    }

    // Output-wide, so after the streams and before the muxer's own options.
    if (spec.shortest) out.push('-shortest');

    // A pass that keeps nothing: everything above it runs, and the pictures go
    // to the null muxer. Nothing after this point applies — there is no file to
    // put an index at the front of and no metadata to write into it.
    if (pass && pass.discard) {
        out.push('-f', 'null', '-');
        return out;
    }

    // Whatever the muxer was told beyond its defaults, gathered before it is
    // written because *where* it goes on the line depends on whether the muxer
    // is wrapped. These reach it through the same `av_opt_set`-with-children
    // route the encoder options take, so they are as exact as the rest of this
    // line — and a `-hls_time` the file was written with but the command did not
    // mention is the sort of omission this bar exists to make impossible.
    const muxerArgs = [];
    if (settings.faststart && spec.format === 'mp4')
        muxerArgs.push(['movflags', '+faststart']);
    for (const k of Object.keys(spec.formatOptions || {}))
        if (spec.formatOptions[k] !== '' && spec.formatOptions[k] !== undefined)
            muxerArgs.push([k, String(spec.formatOptions[k])]);

    // `-metadata` is not one of them and stays where it always was: ffmpeg
    // writes it into the output context's own dictionary rather than through an
    // option table, and `fifo_mux_init` copies that dictionary into the muxer it
    // wraps — so a wrapped render's title reaches the file by the same route.
    if (settings.title) out.push('-metadata', arg(`title=${settings.title}`));
    for (const k of Object.keys(spec.metadata || {}))
        if (spec.metadata[k] !== '') out.push('-metadata', arg(`${k}=${spec.metadata[k]}`));

    // `-f` last before the path, where ffmpeg wants it, and always — not only
    // when the extension disagrees. The render is told which muxer by name, so
    // a command that left it to be guessed from the filename would be a
    // different invocation from the one being run.
    // The pass's own muxer and its own path, where it has them. A version is
    // another output of the same render, so this is the one place the two
    // invocations genuinely part company — and a bar that printed the master's
    // filename twice would be printing a command that writes one file.
    const format = (pass && pass.format) || spec.format;
    // A destination that is allowed to go away is written the way ffmpeg writes
    // one: `-f fifo` is the muxer on the command line and the real muxer is
    // `-fifo_format`'s argument. Exactly what the render does — `Writer::open`
    // allocates a `fifo` context and sets the same keys with `av_opt_set` — so
    // this belongs in the exact half of the bar and the line runs as printed.
    //
    // **A pass writes its own file and answers for itself.** A version at
    // another size is another output with another path, and only a pass whose
    // path is the URL gets the wrapping; the spec's `keepTrying.on` was already
    // decided against the path this spec is writing to (see `keepTrying()` in
    // export/spec.js), so a pass that overrides the path overrides this with it.
    const fifo = (pass && pass.keepTrying) || spec.keepTrying;
    if (fifo && fifo.on && !(pass && pass.path && pass.path !== spec.path)) {
        out.push('-f', 'fifo');
        if (format) out.push('-fifo_format', format);
        out.push('-attempt_recovery', '1');
        if (fifo.queueSize > 0) out.push('-queue_size', String(fifo.queueSize));
        // Seconds here and on the stage; a bare number in an ffmpeg duration is
        // microseconds, so it is printed the way libav reads it.
        if (fifo.waitSeconds >= 0)
            out.push('-recovery_wait_time', String(Math.round(fifo.waitSeconds * 1e6)));
        if (fifo.maxAttempts > 0)
            out.push('-max_recovery_attempts', String(fifo.maxAttempts));
        if (fifo.dropOnOverflow) out.push('-drop_pkts_on_overflow', '1');
        if (fifo.restartWithKeyframe) out.push('-restart_with_keyframe', '1');
        // **The wrapped muxer's own options cannot be written as flags**, and
        // that is not a stylistic choice: the muxer on the command line is
        // `fifo`, ffmpeg applies its output options to *that* context, and
        // `-movflags` on a fifo is "Option movflags not found" and an exit. They
        // travel in fifo's `format_opts`, which is a dictionary spelt as one
        // argument — see `escapeDictArg`. The renderer does the same thing
        // without the string, through `av_opt_set_dict_val`.
        if (muxerArgs.length)
            out.push('-format_opts',
                     arg(muxerArgs
                             .map(([k, v]) => `${escapeDictArg(k)}=${escapeDictArg(v)}`)
                             .join(':')));
    } else {
        for (const [k, v] of muxerArgs) out.push(`-${k}`, arg(v));
        if (format) out.push('-f', format);
    }
    out.push(arg((pass && pass.path) || spec.path || `out.${outputExt()}`));
    return out;
    };

    // One tail for an ordinary render, one per pass for a render that is two.
    // The list is the spec's, so this cannot come to disagree with what the
    // renderer was handed about how many times the range is walked.
    const passes = spec.passes && spec.passes.length ? spec.passes : [null];
    const tails = passes.map(tail);
    const graphs = passes.map(graphOf);

    return { spec, graph: g, graphs, graphUsed, pre, inputs,
             out: tails[tails.length - 1], tails, passes };
}

/// What the bar is describing right now.
///
/// The Capture stage is not part of the render being configured — it is its
/// own pipeline, one device into one file — so while it is up the bar prints
/// *that*, and printing the timeline's render under it would be describing a
/// command nobody is about to run. Everything in a capture is exact: there is
/// no compositing and therefore no filtergraph to translate, which is why the
/// shape is the same minus the one dimmed part.
function describing() {
    if (currentStage() !== 'capture') return null;
    return captureParts();
}

/// The whole thing as one runnable string, which is what Copy puts on the
/// clipboard. Anything outside this module wants `currentCommand()` — the
/// string the bar is actually showing, rather than one built again from a
/// model that may have moved since.
///
/// **Takes the parts where the caller already has them.** `parts()` opens a
/// derivation of its own — that is the point of it, and `freshSpec()` says so —
/// and `draw()` needs the same answer twice, once for the spans on the bar and
/// once for the string behind Copy. Asking for it twice made the bar cost two
/// derivations of the whole edit on every redraw, which at seventy-five clips
/// was 51 ms where 26 would do. The fallback is for `currentCommand()`, which
/// has no parts to hand and is asked before the bar has ever been drawn.
function commandText(from) {
    const cap = describing();
    if (cap) return cap.pre.concat(cap.inputs, cap.out).join(' ');
    const p = from || parts();
    // One line per pass, in order, because that is how a two-pass render is run
    // by hand. Pasted into a shell they run one after the other, which is what
    // this binary does with them in one job.
    //
    // The head is rebuilt per line rather than shared, because a version's
    // `-filter_complex` scales to its own size: the `-i`s are the same and the
    // graph is not.
    return p.tails.map((t, i) => {
        const head = p.pre.concat(p.inputs);
        if (p.graphUsed) head.push('-filter_complex',
                                   arg((p.graphs[i] || p.graph).chains.join(';')));
        return head.concat(t).join(' ');
    }).join('\n');
}

/// The render as an ffmpeg command line, built when asked. Nothing on screen
/// shows it: printed whole it was thousands of characters at a few dozen clips,
/// which nobody read and which cost a layout every frame to cut down to the
/// bar's width. The tests read it, and it says what a render does in terms of
/// the tool it is built on.
export function currentCommand() {
    // A render that copies packets has no timeline behind it — a rewrap is one
    // input and one muxer — so an empty edit is not an empty command.
    if (!describing() && !project.clips.length &&
        !(settings.streams || []).some((s) => parseCopy(s.source))) return '';
    return commandText();
}
