// One media file named at launch — the double-click on a video when this is the
// default player — comes up as a player (ui/player.js): the picture and the
// transport, playing, the editor's chrome and editing keys out of the way, and
// no unsaved document to be asked about on close. Edit brings the editor back.
//
// The headless binary takes the launch file from FFMPEG_BRO_OPEN.

const A = globalThis.__ffmpegBro;

function pump(ms) {
    const steps = Math.max(1, Math.ceil(ms / 20));
    for (let i = 0; i < steps; i++) { wallSleep(20); advanceTime(20); flush(); }
}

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
function press(key) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    pump(40);
}
const shown = (id) => {
    const n = document.getElementById(id);
    return !!n && getComputedStyle(n).display !== 'none';
};

const starts = Array.from(bro.ffmpeg.openAllOnStart || [], String);
ok(starts.length === 1 && !/\.fbro$/.test(starts[0]),
   'one media file reached the UI: ' + JSON.stringify(starts));

for (let i = 0; i < 100 && !A.transport.playing; i++) pump(50);

ok(A.player.active() && document.body.classList.contains('player'), 'it comes up as the player');
same(A.project.clips.length, 1, 'with the file as the one clip');
ok(A.transport.playing, 'already playing');
ok(!A.doc.isModified(), 'and nothing is unsaved: opening a file to watch is not an edit');
ok(/ — ffmpeg-bro$/.test(document.title) && document.title.startsWith(starts[0].split('/').pop()),
   `the window is named for the file (${document.title})`);
ok(shown('controls') && shown('scrubrow') && shown('btn-edit'), 'the transport, the scrub bar and Edit are there');
ok(!shown('topbar') && !shown('spine') && !shown('inspector') && !shown('timeline'),
   'the editor around them is not');
same(A.analysis.readCount(), 0, 'nothing reads the file for a waveform or a filmstrip while it plays');
// Fullscreen floats the controls over the picture, above the clip frames
// (which stack): with no z-index the scrub bar was behind the video.
document.body.classList.add('fs');
flush();
{
    const cs = getComputedStyle(document.getElementById('controls'));
    ok(cs.position === 'fixed' && Number(cs.zIndex) > 0,
       `in fullscreen the controls float above the picture (${cs.position}, z-index ${cs.zIndex})`);
}
document.body.classList.remove('fs');
flush();

// The editor's keys edit, and none of them may reach a clip nobody can see.
press(' ');
ok(!A.transport.playing, 'Space pauses');
const before = A.transport.t;
press('Delete');
press('Backspace');
press('s');
press('q');
press('1');
press('x');
same(A.project.clips.length, 1, 'Delete, Backspace, S, Q and X leave the clip alone');
same(A.shell.currentStage(), 'compose', 'and 1 does not change stage');
ok(A.player.active(), 'still the player');
press('ArrowRight');
ok(Math.abs(A.transport.t - (before + 5)) < 0.05 ||
   Math.abs(A.transport.t - (A.project.clips[0].length - 1e-4)) < 0.05,
   `→ jumps five seconds (${before.toFixed(2)} → ${A.transport.t.toFixed(2)})`);
ok(/^\d+:\d\d$/.test(document.getElementById('tc-current').textContent),
   `the clock reads as a player's (${document.getElementById('tc-current').textContent})`);

// Another file to watch — picked with Ctrl-O, or dropped — takes the place of
// this one rather than going on the end of a timeline nobody can see.
{
    const next = starts[0].replace(/[^/]*$/, 'portrait.mp4');
    setPickedFiles([next]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
    for (let i = 0; i < 100 && !A.transport.playing; i++) pump(50);
    ok(A.player.active(), 'Ctrl-O in the player stays the player');
    same(A.project.clips.length, 1, 'with the picked file in place of the one that was playing');
    ok(A.inputs.inputs.length === 1 && String(A.inputs.inputs[0].path).endsWith('portrait.mp4'),
       `the one input is the new file (${A.inputs.inputs.map((i) => i.path).join(', ')})`);
    ok(A.transport.playing, 'playing it');
    ok(document.title.startsWith('portrait.mp4'), `named for it (${document.title})`);
    ok(!A.doc.isModified(), 'and still nothing unsaved');
}

// Where a long file was left is where it starts next time, with a moment's
// offer to start over (limits lowered: the fixtures are seconds long).
{
    A.player.resumeLimits(1, 0.5);
    const path = String(A.inputs.inputs[0].path);
    press(' ');
    if (A.transport.playing) press(' ');
    press('Home');
    press('.'); press('.');
    for (let i = 0; i < 60; i++) press('.');
    const left = A.transport.t;
    ok(Math.abs(A.player.resumeAt(path) - left) < 0.2, `the place is written down as it moves (${A.player.resumeAt(path)} for ${left.toFixed(2)})`);
    setPickedFiles([path]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
    pump(300);
    ok(A.transport.t > left - 0.1 && A.transport.t < left + 1, `opened again, it starts there (and plays on) (${A.transport.t.toFixed(2)})`);
    const over = document.getElementById('player-resume');
    ok(over.classList.contains('shown') && /Start over/.test(over.textContent), `and offers to start over (“${over.textContent}”)`);
    over.click();
    pump(100);
    ok(A.transport.t < 0.3 && !over.classList.contains('shown'), 'which goes back to the beginning');
    A.player.resumeLimits(300, 30);
}

// Edit: the editor, all of it, and the reading the player put off.
press('e');
pump(200);
ok(!A.player.active() && !document.body.classList.contains('player'), 'E opens the editor');
ok(shown('topbar') && shown('spine') && shown('timeline'), 'with its stages and timeline back');
ok(!A.doc.isModified(), 'still unmodified: nothing was edited');
for (let i = 0; i < 100 && A.analysis.readCount() === 0; i++) pump(50);
ok(A.analysis.readCount() > 0, 'and the clip is read for its waveform and filmstrip now');
press('s');
same(A.project.clips.length, 2, 'the editor\'s keys edit again (S splits)');

console.log(`\nPASS ui_open_player — ${checks} checks`);
