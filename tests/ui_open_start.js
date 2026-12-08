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

// ── keyframe ticks past a list that stopped short ───────────────────────────
//
// A long file with no index is scanned, and the scan stops (at its deadline, or
// at 4000 entries): ticks used to stop there however far in the timeline was
// zoomed. The part on screen is now read in windows past the list's end. The
// fixture has a keyframe every two seconds; its list cut at two entries ([0, 2])
// is what such a file gives, and the second clip shows source 4–6 s.
{
    const K = A.keyframes;
    const second = A.project.clips.find((c) => c.start === 2);
    same(JSON.stringify(K.clipKeyframes(second)), '[2,4]', 'the whole list: ticks at the clip\'s 4 s and 6 s');
    K.setKeyframeListMax(2);
    same(JSON.stringify(K.clipKeyframes(second)), '[]', 'cut short, the list says nothing about the clip');
    same(JSON.stringify(K.clipKeyframes(second, { from: 0, to: 4 })), '[2,4]',
         'with the part on screen, that part is read past the list\'s end');
    A.selectMany([second]);
    same(K.stepKeyframe(2.5, 1), 4, 'and the next-keyframe key finds one there too');
    A.selectMany([]);
    K.setKeyframeListMax(0);
}

// ── a later launch, handed to this window ───────────────────────────────────
//
// A second `ffmpeg-bro x.mp4`, or a file opened from the file manager, goes to
// the window already open (runApp claims the channel; ui/instance-lock.js
// listens). It arrives as bro.app's `instance` event, with paths relative to
// where that launch was started. One file is somebody watching it, as at
// launch: it plays in the player, even with the editor showing, and an edit
// with unsaved work is asked about first. bro's `_simulateInstance` delivers
// one exactly as a real launch is.
{
    const firstPath = A.inputs.inputs[0].path;
    const dir = firstPath.replace(/[\\/][^\\/]*$/, '');
    const name = firstPath.slice(dir.length + 1);
    const before = A.project.clips.length;
    const sheet = (f) => document.querySelector(`[data-f="${f}"]`);

    A.doc.touch();
    bro.app._simulateInstance([name], dir);
    pump(200);
    ok(!!sheet('unsaved-cancel'), 'with unsaved work in the editor, it asks before playing a handed-over file');
    sheet('unsaved-cancel').click();
    pump(100);
    ok(!A.player.active() && A.project.clips.length === before, 'Cancel keeps the edit and plays nothing');

    // With the edit playing: its render is the clock while it plays, and left
    // running it carried the new file's playhead off to where the edit was.
    A.doc.untouch();
    A.play();
    pump(1500);
    ok(A.transport.playing && A.transport.t > 1, `the edit is playing (${A.transport.t.toFixed(2)} s)`);
    bro.app._simulateInstance([name], dir);
    pump(400);
    ok(A.transport.t < 1, `the handed-over file plays from its start (${A.transport.t.toFixed(2)} s)`);
    ok(A.player.active(), 'a handed-over file plays in the player, as the same launch would have on its own');
    const playing = A.project.clips[0];
    ok(A.project.clips.length === 1 && playing.input && playing.input.path === firstPath,
       'with its path made absolute against the launch\'s own directory');
    ok(A.transport.playing, 'and it is playing');

    const lock = document.getElementById('doc-lock');
    ok(!!lock, 'the bar carries the padlock');
    // Headless holds no channel (nothing to hand to it), so it reads as another
    // window having them; locking and unlocking say what they did.
    same(lock.getAttribute('data-state'), 'elsewhere', 'headless holds no channel');
    lock.click();
    pump(40);
    same(lock.getAttribute('data-state'), 'locked', 'pressed, the window keeps to itself');
    ok(lock.classList.contains('on') && /opens another window/.test(lock.title),
       'and the padlock says so');
    lock.click();
    pump(40);
    same(lock.getAttribute('data-state'), 'elsewhere', 'pressed again, it asks for the channel back');
}

console.log(`\nPASS ui_open_start — ${checks} checks`);
