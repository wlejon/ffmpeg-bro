// A document named at launch — `ffmpeg-bro edit.fbro`, or one opened from the
// Finder — opens as Open opens one.
//
// It used to be opened from inside the playback stage's set-up, before the
// controls had handed ui/residency.js the means to build a clip's decoder. The
// first thing an Open does is put the playhead at zero, the clip there had no
// element, and the open threw on it: the clips were laid out, but the view was
// not fitted, the bar said "Untitled" over the file's name (so Save asked where
// to put it) and the undo history reached back to the empty timeline.
//
// The headless binary takes the launch file from FFMPEG_BRO_OPEN; CMakeLists.txt
// writes the document (two clips of the first fixture) and sets it.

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

const starts = Array.from(bro.ffmpeg.openAllOnStart || [], String);
ok(starts.length === 1 && /start\.fbro$/.test(starts[0]),
   'the launch file reached the UI: ' + JSON.stringify(starts));

pump(300);

same(A.project.clips.length, 2, 'both clips of the document are on the timeline');
same(A.doc.documentName(), 'start.fbro', 'the document is the file it was opened from');
same(document.getElementById('doc-title').textContent, 'start.fbro',
     'and the bar says so, rather than "Untitled"');
ok(!A.doc.isModified(), 'nothing is unsaved in a document just opened');
ok(!A.history.canUndo(), 'an undo does not reach back past the open to an empty timeline');
const first = A.project.clips.find((c) => c.start === 0);
ok(first && first.video, 'the clip under the playhead has its decoder');
same(A.transport.t, 0, 'the playhead is at the start');

console.log(`\nPASS ui_open_start — ${checks} checks`);
