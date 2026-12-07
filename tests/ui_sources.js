// The Sources stage, driven the way a person drives it.
//
// The stage used to be a read-only list derived from the timeline, and what it
// has become is the input editor: a path or a URL typed in, a demuxer forced,
// an option set, a window cut, and then the clip that is made from all of that.
// So this follows one input from being added to being rendered —
//
//   - added by typing a path, with no clip anywhere near it, because an input
//     with nothing cut from it is an ordinary state and the whole reason this
//     stage is not derived from the timeline any more;
//   - configured: `-f` forced from the demuxer picker, `-probesize` set from
//     the option column, a `-ss`/`-to` window that shortens the input;
//   - stated: every one of those printed by the command bar **before** its own
//     `-i`, because an input option after the `-i` is an output option meaning
//     something else;
//   - used: `Use on the timeline` makes a clip of it, the clip is as long as
//     the window and not as long as the file, and the spec the renderer is
//     handed carries the input list with the clip pointing into it;
//   - refused: an option no demuxer has stops the open and says which key.
//
// Usage: ffmpeg-bro-headless ui/ tests/ui_sources.js -- <media-file>

const args = (globalThis.scriptArgs || []).filter((a) => a !== '--');
const media = args[0];
assert(media, 'pass a media file: ... tests/ui_sources.js -- <file>');

function pump(ms) {
    const steps = Math.max(1, Math.ceil(ms / 20));
    for (let i = 0; i < steps; i++) { wallSleep(20); advanceTime(20); flush(); }
}

function waitFor(what, predicate, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (predicate()) return true;
        pump(40);
    }
    assert(false, `timed out waiting for ${what}`);
    return false;
}

const el = (id) => document.getElementById(id);
const q = (sel, root) => (root || document).querySelector(sel);
const qq = (sel, root) => (root || document).querySelectorAll(sel);
const f = (name) => q(`[data-f="${name}"]`);

let checks = 0;
function ok(cond, what) {
    checks++;
    console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${what}`);
    assert(cond, what);
}
function same(actual, expected, what) {
    if (actual !== expected) {
        console.log(`    expected: ${expected}`);
        console.log(`    actual:   ${actual}`);
    }
    ok(actual === expected, what);
}

/// A click, the way the app hears one.
const click = (node) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));

/// Typing into a field and leaving it, which is when a text control commits —
/// on `change`, never on `input`, so a value is not applied halfway through
/// being typed.
function type(node, value) {
    node.value = value;
    node.dispatchEvent(new Event('change', { bubbles: true }));
}

waitFor('app.js to finish', () => globalThis.__ffmpegBroReady);
const A = globalThis.__ffmpegBro;

// ── an input with no clip ──────────────────────────────────────────────────

console.log('\nan input exists without a clip');
A.shell.goTo('sources');
pump(60);

ok(A.inputs.inputs.length === 0, 'nothing is loaded yet');
ok(el('src-list').textContent.indexOf('No inputs') >= 0,
   'and the list says so rather than sitting empty');

type(el('src-path'), media);
click(el('src-add'));
pump(60);

ok(A.inputs.inputs.length === 1, 'typing a path and pressing Add makes one input');
const input = A.inputs.inputs[0];
ok(A.project.clips.length === 0, 'and no clip — an input is not a clip');
ok(!!input.probe, 'it was probed the moment it was added');
ok(el('src-list').textContent.indexOf('unused') >= 0,
   'the list says it is unused rather than hiding it');
ok(el('src-detail').textContent.indexOf('What came back') >= 0,
   'and the panel reads out what it contains');

// A right click on the row is a menu of what can be done with it.
{
    const rowBox = document.querySelector('.src-row').getBoundingClientRect();
    // A real right press and release (this file's `click` is a DOM click).
    mouseDown(rowBox.left + 40, rowBox.top + rowBox.height / 2, 2);
    mouseUp(rowBox.left + 40, rowBox.top + rowBox.height / 2, 2);
    pump(40);
    const labels = Array.from(document.querySelectorAll('.ctx-item .ctx-label'), (n) => n.textContent);
    ok(labels.includes('Use on the timeline') && labels.includes('Copy its path') &&
       labels.includes('Remove'),
       `a right click on a source opens its menu (${labels.join(' | ')})`);
    keyDown('Escape'); keyUp('Escape');
    pump(20);
    ok(!document.querySelector('.ctx-menu'), 'and Escape closes it');

    // A read in the panel — the words, the marks — is its own buttons as a menu.
    const read = Array.from(document.querySelectorAll('.src-read-line'))
        .find((n) => n.querySelector('button'));
    ok(!!read, 'the panel has a read with something to press');
    if (read) {
        const rb = read.getBoundingClientRect();
        mouseDown(rb.left + 20, rb.top + rb.height / 2, 2);
        mouseUp(rb.left + 20, rb.top + rb.height / 2, 2);
        pump(40);
        const items = Array.from(document.querySelectorAll('.ctx-item .ctx-label'), (n) => n.textContent);
        const btns = Array.from(read.querySelectorAll('button'), (b) => b.textContent.trim());
        ok(items.length === btns.length && !items.includes('Copy its path'),
           `a right click on a read is its own buttons, not the source's (${items.join(' | ')})`);
        keyDown('Escape'); keyUp('Escape');
        pump(20);
    }
}
// One line per stream, not six rows: the codec, and what that kind of stream is
// described by. The rest — profile, language, pixel aspect — is on the line's
// tooltip, because this readout is the one most often looked at on the stage
// and it used to be forty rows on an ordinary camera file.
{
    const lines = qq('.src-stream');
    ok(lines.length === input.probe.streams.length,
       `one line per stream, ${lines.length} of them`);
    const v = Array.from(lines).find((n) => n.textContent.indexOf('V0') === 0);
    ok(!!v && v.textContent.indexOf(input.probe.video.codec) >= 0,
       `the video line names its codec: ${v && v.textContent.replace(/\s+/g, ' ').trim()}`);
    ok(v.title.indexOf(input.probe.video.codecLong || input.probe.video.codec) >= 0,
       'and the long name is the tooltip rather than a row of its own');
}

// The spine states the stage, and what it states is the inputs — not the files
// on the timeline, which is what it counted before there were inputs.
ok(q('[data-stage="sources"]').textContent.indexOf('1 input') >= 0,
   `the spine counts inputs: ${q('[data-stage="sources"]').textContent.replace(/\s+/g, ' ').trim()}`);

// The token, which is how an input's options reach playback: a `<video src>` is
// only a string, so the string names the input.
ok(/^\/@input\//.test(input.src), `it is registered for playback as ${input.src}`);

// ── the demuxer, forced ────────────────────────────────────────────────────

console.log('\nthe demuxer');
const probedFormat = input.probe.format.name;
ok(el('src-detail').textContent.indexOf(probedFormat) >= 0,
   `what it probed as is stated: ${probedFormat}`);

click(f('demuxpick'));
pump(40);
ok(!!f('demuxsearch'), 'the picker is a search over the demuxers, not a list of the good ones');
const searchField = f('demuxsearch');
searchField.value = probedFormat.split(',')[0];
searchField.dispatchEvent(new Event('input', { bubbles: true }));
pump(40);
const offered = Array.from(qq('[data-demuxer]')).map((b) => b.getAttribute('data-demuxer'));
ok(offered.indexOf(probedFormat) >= 0,
   `searching finds it by name among ${offered.length} shown`);

// Found by walking the buttons rather than by an attribute selector: a
// demuxer's name is "mov,mp4,m4a,3gp,3g2,mj2" and a comma inside a selector
// is where this engine starts a second selector.
const pick = Array.from(qq('[data-demuxer]'))
    .find((b) => b.getAttribute('data-demuxer') === probedFormat);
ok(!!pick, 'the one it probed as is among them');
click(pick);
pump(60);
same(input.format, probedFormat, 'picking one forces it — that is what -f means');
ok(el('src-list').textContent.indexOf(`-f ${probedFormat}`) >= 0,
   'and the list says what is set on it, in ffmpeg’s own words');

// ── the demuxer's options ──────────────────────────────────────────────────

console.log('\nits options');
ok(!!f('demuxoptsearch'), 'the demuxer’s own option table is a column beside it');
ok(el('src-options').textContent.indexOf('options ·') >= 0,
   `the column is headed with how many there are: ` +
   el('src-options').textContent.slice(0, 40).replace(/\s+/g, ' ').trim());

const optSearch = f('demuxoptsearch');
optSearch.value = 'probesize';
optSearch.dispatchEvent(new Event('input', { bubbles: true }));
pump(40);
const probeField = q('[data-opt="probesize"]');
ok(!!probeField, 'searching the table finds libavformat’s own -probesize');
type(probeField, '4000000');
pump(60);
same(input.options.probesize, '4000000', 'setting it puts it in the input’s bag');
ok(!!input.probe, 'and the input was opened again with it, successfully');

// ── the decoders, which are not the demuxer ────────────────────────────────
//
// A decoder belongs to an `-i`, which is why its options live here and not on
// the Encode stage: ffmpeg writes `-skip_frame` in front of the same `-i` that
// `-probesize` goes in front of, and for the same reason — both are decisions
// taken while this input is being read. They are a *different bag* from the
// demuxer's because they are a different object with a different table, and
// there is a column per codec the file turned out to carry.

console.log('\nthe decoders reading it');
{
    const codec = input.probe.video.codec;
    const search = f(`decoptsearch-${codec}`);
    ok(!!search, `the ${codec} decoder's own option table is a column too`);
    search.value = 'skip_frame';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    pump(40);
    const field = q('[data-opt="skip_frame"]');
    ok(!!field, 'searching it finds libavcodec’s own -skip_frame');
    type(field, 'nokey');
    pump(80);
    same(input.decoderOptions.skip_frame, 'nokey',
         'setting it puts it in the input’s decoder bag, not the demuxer’s');
    same(input.options.skip_frame, undefined,
         'which is a different bag, because it is a different object');
    ok(!!input.probe, 'and the input is still openable with it');

    same(A.exporter.buildSpec().inputs[0].decoderOptions.skip_frame, 'nokey',
         'the renderer is handed it on the input');
    // Left set: the command bar has no `-i` to print until something is cut
    // from this input, so where it lands in the line is checked below with the
    // rest of what goes in front of one.
}

// ── the window ─────────────────────────────────────────────────────────────

console.log('\nthe window');
const whole = A.inputs.lengthOf(input);
ok(whole > 3, `the file is ${whole.toFixed(2)}s, long enough to cut a window out of`);

type(f('srcss'), '1');
pump(60);
type(f('srcto'), '3');
pump(60);
same(input.ss, 1, '-ss is what the input starts at');
same(input.to, 3, '-to is what it stops at');
const windowed = A.inputs.lengthOf(input);
ok(Math.abs(windowed - 2) < 0.1,
   `so the input is two seconds long, not ${whole.toFixed(2)} (${windowed.toFixed(2)})`);
// The sentence this stage exists to make sayable, on the field it is about
// rather than as a paragraph under it: a stage states, a manual explains.
ok(f('srcss').title.indexOf('in-point') >= 0,
   'and the field itself says an input seek is not a clip’s in-point');
ok(f('srcss').title.indexOf('-ss') >= 0,
   'along with the flag it writes, which is no longer the label');

// ── used on the timeline ───────────────────────────────────────────────────

console.log('\nused on the timeline');
click(f('srcuse'));
waitFor('the clip to arrive', () => A.project.clips.length > 0);
waitFor('a decoded frame', () => A.video() && A.video().videoWidth > 0);
const clip = A.project.clips[0];

ok(clip.input === input, 'the clip references the input rather than carrying a path');
ok(Math.abs(clip.length - 2) < 0.1,
   `and is as long as the window, not as long as the file (${clip.length.toFixed(2)}s)`);
same(clip.src, input.src, 'its <video> plays the input’s token, so the options reach playback');
ok(A.video().videoWidth > 0, 'and it decodes: the token opened the file with -f and -probesize');

A.shell.goTo('sources');
pump(40);
ok(el('src-list').textContent.indexOf('1 clip') >= 0, 'the list now says one clip is cut from it');
ok(f('srcremove').disabled,
   'and it cannot be removed while something is cut from it — a clip needs an input');

// ── the command says all of it, in front of the -i ─────────────────────────

console.log('\nwhat the command says');
const cmd = A.command.currentCommand();
console.log(`  ${cmd.slice(0, 220)}`);

const dashI = cmd.indexOf('-i ');
ok(dashI > 0, 'the command has an input');
const before = cmd.slice(0, dashI);
ok(before.indexOf(`-f ${probedFormat}`) >= 0, '-f is before the -i');
ok(before.indexOf('-probesize 4000000') >= 0, 'and so is the demuxer option');
ok(before.indexOf('-ss 1') >= 0 && before.indexOf('-to 3') >= 0,
   'and so is the window — after the -i, -ss would seek the output instead');
// A decoder option too, and for the same reason: after the `-i` the same word
// is an output option meaning something else entirely.
ok(before.indexOf('-skip_frame nokey') >= 0, 'and so is the decoder option');

// ── the spec the renderer is handed ────────────────────────────────────────

console.log('\nthe spec');
const spec = A.exporter.buildSpec();
ok(Array.isArray(spec.inputs) && spec.inputs.length === 1,
   'the spec carries the input list');
same(spec.inputs[0].format, probedFormat, 'with the forced demuxer on it');
same(spec.inputs[0].options.probesize, '4000000', 'and its options');
same(spec.inputs[0].ss, 1, 'and its window');
same(spec.inputs[0].decoderOptions.skip_frame, 'nokey',
     'and the decoder options, in a bag of their own');
same(spec.clips[0].input, 0, 'and the clip points into the list by index');

delete input.decoderOptions.skip_frame;
A.inputs.reprobe(input);
pump(40);

// ── an option nothing takes is an error ────────────────────────────────────

console.log('\nan unknown option is refused, not shrugged at');
input.options.no_such_option = '1';
A.inputs.reprobe(input);
ok(!input.probe && input.error.indexOf('no_such_option') >= 0,
   `the open is refused and the key is named: ${input.error}`);
delete input.options.no_such_option;
A.inputs.reprobe(input);
ok(!!input.probe && !input.error, 'and taking it out again opens the file');

// ── a URL is an ordinary input, opened off this thread ─────────────────────
//
// **Nothing here reaches a network and nothing here needs one.** The address is
// 192.0.2.1, which RFC 5737 reserves for documentation and which is therefore
// never assigned to anything — so what this section asserts is what this
// application does while an open is going nowhere, which is a fact about this
// code. It never asserts that something answered; a test that needed a server
// would be a suite that fails on a train.
//
// Three claims, in order of what they are worth:
//
//   - **Adding a URL returns at once.** It did not before: `probe()` is
//     synchronous, and this thread is the whole application — stage views are
//     never unmounted and the viewer's `<video>` elements are the decoders — so
//     a four-second open was a four-second frozen window.
//   - **The stage says it is connecting, and offers to stop.**
//   - **The stop reaches the open.** `bro.ffmpeg.probes.cancel` sets the
//     `AVIOInterruptCB` libav polls, which is the only thing that can abort a
//     connect already in progress; the input then settles as `stopped` rather
//     than as a fault nobody caused.

console.log('\na URL is an input like any other, opened off this thread');
const protocols = bro.ffmpeg.protocols.input;
ok(protocols.indexOf('https') >= 0, `https is linked in (${protocols.length} input protocols)`);

const nowhere = 'https://192.0.2.1/clip.mp4';
type(el('src-path'), nowhere);
const beforeAdd = Date.now();
click(el('src-add'));
const addMs = Date.now() - beforeAdd;
const url = A.inputs.inputs[A.inputs.inputs.length - 1];

ok(addMs < 500, `adding it returns in ${addMs}ms — the open is on a thread of its own`);
same(url.path, nowhere, 'the URL is kept as written, not resolved against the document');
ok(/^\/@input\//.test(url.src), 'and it gets a token, which is what makes it playable at all');
ok(A.inputs.opening(url), 'the input is opening rather than probed');
ok(el('src-detail').textContent.indexOf('https') >= 0,
   'the panel names the protocol it will go through');
ok(!!f('protooptsearch'), 'and offers the protocol’s own options beside the demuxer’s');

pump(200);
// A machine with no route at all answers "network unreachable" at once, and
// then there is nothing left to stop — a real outcome and not a failure, so the
// half that needs a *blocked* open is skipped rather than failed, the way every
// suite here skips what its fixture cannot provide. The claim above it, that
// adding one did not block, holds either way.
if (A.inputs.opening(url)) {
    ok(el('src-detail').textContent.indexOf('Connecting') >= 0,
       'while it waits the panel says Connecting, with the seconds against the deadline');
    ok(!!f('srcstop'), 'and offers to stop');
    ok(A.project.clips.length === 1,
       'and the rest of the application kept running — the timeline is untouched');
    click(f('srcstop'));
    waitFor('the open to give up', () => !A.inputs.opening(url), 5000);
    same(url.error, 'stopped',
         'Stop aborts the open itself and the input says so, rather than reporting a fault');
} else {
    console.log(`  SKIP  nothing to stop: this machine answered at once (${url.error})`);
    ok(!url.probe && !!url.error, `and the input says why: ${url.error}`);
}

A.inputs.removeInput(url);
pump(40);
ok(A.inputs.inputs.length === 1, 'an input with no clip is removed by asking');

// ── a remote input, saved locally as the stream copy it is ─────────────────
//
// **Driven without the network**, which is the only way this can be a test: an
// input shaped like a stream — an `origin` naming where it came from — is
// handed to `addInput` directly, pointed at the fixture. What is checked is
// everything downstream of opening it, which is all of the part that is this
// application's.
//
// Three claims:
//
//   - **`Save a local copy` pulls it in the background and without walking
//     anywhere** — a fetch is not a render and takes no job slot;
//   - **it is a copy and not a re-encode.** Every row is a `copy:`, or the whole
//     point of doing it in this application rather than with a downloader is
//     gone;
//   - **and `Describe it…` is still the way to take the decisions by hand**,
//     which is the Write stage and a range on a row.

A.shell.goTo('sources');
pump(100);
{
    const streamed = A.inputs.addInput({
        path: media,
        name: 'Twitch VOD 123 1080p60',
        origin: 'https://www.twitch.tv/videos/123',
    });
    waitFor('the stream to open', () => !!streamed.probe || !!streamed.error);
    A.drawSources();
    pump(60);
    // Chosen by clicking its row, which is how the detail column is pointed at
    // an input: `addInput` is the model and the stage's own add path is what
    // normally selects what it just made.
    const pickRow = () => { click(q(`[data-input="${streamed.id}"]`)); pump(60); };
    pickRow();

    // ── where it goes, before anything goes there ──────────────────────────
    //
    // The first question this feature was asked in use was "where is it
    // downloading to", and the honest answer was that it depended: beside the
    // document, or — with none open — the directory the application happened to
    // be started in, which nothing on the screen said. Fourteen gigabytes with
    // no stated destination is a file you find with a search.
    ok(!!f('srccopydir'),
       'the card offers to choose where copies go, before one has been made');
    same(A.localcopy.copyFolder(), '',
         'and nothing is chosen to begin with — the document decides');
    ok(el('src-detail').textContent.indexOf(A.localcopy.copyFolder() || '.') >= 0,
       'the folder is on the card as a path rather than left to be guessed at');

    A.localcopy.useCopyFolder('D:/vods');
    A.drawSources(); pump(20); pickRow();
    ok(el('src-detail').textContent.indexOf('D:/vods') >= 0,
       'a chosen folder is what the card says');
    ok(!!f('srccopydirclear'),
       'and there is a way back to beside the document');
    click(f('srccopydirclear'));
    pump(20); pickRow();
    same(A.localcopy.copyFolder(), '', 'which clears it');
    ok(!f('srccopydirclear'),
       'and takes its own button away, since there is nothing left to clear');

    // ── the pull ───────────────────────────────────────────────────────────
    //
    // The press starts a fetch and stays here. It used to lay a clip out,
    // walk to the Write stage and fill a render in — right about a copy being a
    // render, wrong about the machinery, because the render is the one job slot
    // and a download held it for as long as it took.
    const wasStage = A.shell.currentStage();
    click(f('srclocal'));

    const job = A.localcopy.copiesOf(streamed);
    ok(!!job, 'the card knows about this input’s pull now');
    ok(job.sameClock,
       'one rendition, one clock: a moment found in the copy is the input’s own');
    same(job.video.state, 'probing', 'and the stream is already being opened');

    pump(120);
    same(A.shell.currentStage(), wasStage,
         'the press starts the pull and stays where it is — nothing to walk to');
    ok(!A.exporter.isRunning(),
       'and the render is untouched: a fetch is not in the job slot');

    waitFor('the copy to land', () => job.video.state === 'done' ||
                                      job.video.state === 'failed', 60000);
    same(job.video.state, 'done', `the copy is here (${job.video.error || 'no error'})`);
    ok(/\.mkv$/.test(streamed.localCopy || ''),
       `and the input knows where it is: ${streamed.localCopy}`);

    // What came out is the stream, copied. Read back rather than asserted from
    // the spec: "the rows said copy:" is not the same claim as "the file has the
    // packets in it".
    const back = bro.ffmpeg.probe(streamed.localCopy);
    ok(back && back.streams.length > 0, `the file opens (${back.streams.length} streams)`);
    ok(!back.streams.some((s) => s.kind === 'data'),
       'with no data stream, which Matroska will not hold');

    A.drawSources();
    pump(60);
    pickRow();
    ok(!!f('srclocaluse'),
       'once a copy is here the card offers to point the input at it, so everything ' +
       'after this reads local media');

    // ── and the same copy, by hand ─────────────────────────────────────────
    //
    // The press takes every decision, and those are defaults rather than the
    // only answers. A section, another container or simply reading the command
    // first are the Write stage's, and this is the door to it.
    A.openInput(streamed, { quiet: true });
    pump(120);
    A.shell.goTo('sources');
    pickRow();
    click(f('srclocalhand'));
    pump(120);
    same(A.shell.currentStage(), 'write', 'Describe it… walks to the stage that writes files');

    const S = A.exporter.currentSettings();
    same(S.container, 'matroska',
         'Matroska, because a copy has to go into a container that will hold what is ' +
         'being copied');
    ok(/\.mkv$/.test(S.path || ''), `and a path was filled in: ${S.path}`);
    ok(S.streams.length > 0, 'the stream list was written');
    ok(S.streams.every((s) => String(s.source || '').startsWith('copy:')),
       'every row is a copy — no decode and no encode, which is the whole point');
    ok(!S.streams.some((s) => s.kind === 'data'),
       'and no data row, which Matroska will not hold');
    ok(!A.exporter.isRunning(), 'nothing has been started — the invocation is there to read');
    console.log(`  ${streamed.name}: copy → ${streamed.localCopy}`);

    // The file this section really wrote. It lands beside the document,
    // and a test with no document open has none — so it lands in the working
    // directory, which for ctest is the repository. Cleaned up here rather than
    // gitignored: a pattern in .gitignore would hide the next thing that starts
    // writing there by accident.
    const fs = require('fs');
    try { fs.unlinkSync(streamed.localCopy); } catch (e) { /* it is allowed not to be there */ }
}

// ── a VOD cut into many pieces ─────────────────────────────────────────────
//
// supercut writes each moment it is asked for to a file of its own, named after
// the recording and the window (ui/cut-name.js), and a document made of a VOD is
// dozens of them. Listed one card each they were a column of near-identical
// timestamps with the clip count pushed past the column's edge. Cuts of one
// recording are one heading over a line per window; a heading of many starts
// closed; a single cut is an ordinary row; and nothing is wider than the list.
{
    const fs = require('fs');
    const dir = `${require('path').resolve('out')}/cuts-of-a-vod`;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const LONG = 'vids-2022-11-16_14-38-59_the_whole_afternoon_stream';
    const made = [];
    const cutOf = (stem, from, to) => {
        const path = `${dir}/${stem}-${from.toFixed(3)}-${to.toFixed(3)}.mkv`;
        fs.copyFileSync(media, path);
        made.push(path);
        return path;
    };
    for (let i = 0; i < 14; i++) cutOf(LONG, 100 + i * 211.5, 124.25 + i * 211.5);
    cutOf('short-rec', 30, 41.5);
    cutOf('short-rec', 5, 12);
    const lone = cutOf('one-cut-of-a-recording-with-a-name-far-too-long-for-the-column', 9, 20);
    A.shell.goTo('sources');
    for (const path of made) A.inputs.addInput({ path });
    waitFor('the cuts to be probed',
            () => A.inputs.inputs.every((i) => i.probe || i.error), 60000);
    A.drawSources();
    pump(60);

    const list = q('#src-list');
    const big = q(`.src-group[data-group="${LONG}"]`);
    ok(big, 'the fourteen cuts of one recording are under one heading');
    ok(big && /14 cuts/.test(big.textContent), 'which says how many');
    ok(big && !big.classList.contains('open'), 'and starts closed, being many');
    const bigIds = A.inputs.inputs.filter((i) => i.path.indexOf(LONG) >= 0).map((i) => i.id);
    ok(bigIds.every((id) => !q(`#src-list [data-input="${id}"]`)), 'so none of them is a row yet');

    const small = q('.src-group[data-group="short-rec"]');
    ok(small && small.classList.contains('open'), 'two cuts are a heading too, open');
    const smallRows = Array.from(list.querySelectorAll('.src-row.cut'));
    same(smallRows.length, 2, 'with a line per cut under it');
    same(smallRows.map((r) => r.querySelector('.src-name').textContent).join(' | '),
         '0:05 – 0:12 | 0:30 – 0:41', 'each naming its window of the recording, in the order of the recording');

    const loneInput = A.inputs.inputs.find((i) => i.path === lone);
    const loneRow = q(`#src-list [data-input="${loneInput.id}"]`);
    ok(loneRow && !loneRow.classList.contains('cut'), 'a recording cut once is an ordinary row');

    const edge = list.getBoundingClientRect().right;
    const over = Array.from(list.querySelectorAll('.src-row, .src-group, .src-used, .src-name'))
        .filter((n) => n.getBoundingClientRect().right > edge + 0.5);
    same(over.length, 0, 'nothing in the list reaches past its right edge');
    const used = loneRow.querySelector('.src-used').getBoundingClientRect();
    ok(used.width > 0 && used.right <= edge, 'a long name leaves its clip count in view');

    click(big);
    pump(30);
    const opened = q(`.src-group[data-group="${LONG}"]`);
    ok(opened.classList.contains('open'), 'a click on the heading opens it');
    ok(bigIds.every((id) => q(`#src-list [data-input="${id}"]`)), 'and its fourteen cuts are rows');

    // The arrow keys walk the rows as they are shown, not the order of the -i list.
    const shown = Array.from(list.querySelectorAll('[data-input]'), (n) => n.getAttribute('data-input'));
    const at = shown.indexOf(smallRows[0].getAttribute('data-input'));
    click(q(`#src-list [data-input="${shown[at]}"]`));
    pump(30);
    q(`#src-list [data-input="${shown[at]}"]`).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    pump(30);
    ok(q(`#src-list [data-input="${shown[at + 1]}"]`).classList.contains('on'),
       'Down from a cut picks the row drawn under it');

    screenshot('out/sources-cuts.png');
    for (const input of A.inputs.inputs.filter((i) => made.indexOf(i.path) >= 0))
        A.inputs.removeInput(input);
    fs.rmSync(dir, { recursive: true, force: true });
}

screenshot('out/sources.png');
console.log(`\nPASS ui_sources — ${checks} checks`);
