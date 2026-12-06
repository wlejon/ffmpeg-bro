import {
    pump,
    waitFor,
    el,
    click,
    drag,
    dropOn
} from './index.js';

let checks = 0;
function ok(cond, what) {
    checks++;
    console.log((cond ? 'PASS: ' : 'FAIL: ') + what);
    globalThis.assert(cond, what);
}

waitFor('app ready', () => globalThis.__ffmpegBroReady);
const A = globalThis.__ffmpegBro;
pump(100);

dropOn('#dropzone', ['build/fixtures/landscape.mp4']);
waitFor('clip loaded', () => A.project.clips.length > 0);
pump(100);

ok(A.project.clips.length === 1, 'landscape clip loaded');
const cropbox = el('#cropbox');
ok(cropbox.classList.contains('hidden'), '#cropbox initially hidden');

click('#btn-crop');
pump(40);
ok(!cropbox.classList.contains('hidden'), '#cropbox visible after #btn-crop clicked');
ok(el('#btn-crop').classList.contains('on'), '#btn-crop has .on class');

const clip = A.project.selected;
ok(clip !== null, 'clip is selected for cropping');

const cropBeforeNW = Object.assign({}, clip.xform.crop);
drag('.ch[data-h="nw"]', { dx: 30, dy: 20 });
pump(40);
ok(clip.xform.crop.l > cropBeforeNW.l, 'crop left increased after nw handle drag');
ok(clip.xform.crop.t > cropBeforeNW.t, 'crop top increased after nw handle drag');

const cropBeforeSE = Object.assign({}, clip.xform.crop);
drag('.ch[data-h="se"]', { dx: -30, dy: -20 });
pump(40);
ok(clip.xform.crop.r > cropBeforeSE.r, 'crop right increased after se handle drag');
ok(clip.xform.crop.b > cropBeforeSE.b, 'crop bottom increased after se handle drag');

// A drag inside the box places the cropped piece: what it holds stays, and
// the piece moves (a pan). With Alt the box holds still and the picture slides
// under it, which is what changes the crop.
const cropBeforeMove = Object.assign({}, clip.xform.crop);
const panBefore = { x: clip.xform.panX, y: clip.xform.panY };
drag('.ch[data-h="move"]', { dx: 10, dy: 10 });
pump(40);
ok(clip.xform.panX > panBefore.x && clip.xform.panY > panBefore.y,
   'a drag inside the crop box moves the cropped piece');
ok(['l', 'r', 't', 'b'].every((k) => clip.xform.crop[k] === cropBeforeMove[k]),
   'and keeps what the crop holds');

{
    const h = el('.ch[data-h="move"]');
    const r = h.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const before = Object.assign({}, clip.xform.crop);
    const ev = (type, target, dx) => target.dispatchEvent(new MouseEvent(type,
        { clientX: x + dx, clientY: y + dx, button: 0, altKey: true, bubbles: true }));
    ev('mousedown', h, 0);
    ev('mousemove', document, 10);
    ev('mouseup', document, 10);
    pump(40);
    ok(clip.xform.crop.l < before.l && clip.xform.crop.r > before.r &&
       clip.xform.crop.t < before.t && clip.xform.crop.b > before.b,
       'Alt+drag slides the picture under a box that holds still, so the crop window moves');
}

click('#btn-crop');
pump(40);
ok(cropbox.classList.contains('hidden'), '#cropbox hidden after second #btn-crop click');
ok(!el('#btn-crop').classList.contains('on'), '#btn-crop lost .on class');

console.log('All ' + checks + ' checks PASS');
