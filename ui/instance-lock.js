// One window, unless one is kept to itself.
//
// A file opened from the file manager, or a second `ffmpeg-bro x.mp4` from a
// shell, goes to the window already open: the launch hands its files over
// (bro.app's `instance` event; runApp in src/native/app_main.h claims the
// channel) and exits. That is the default because a second window per
// double-click is the thing nobody asked for.
//
// The padlock in the bar is the exception. **Locked, this window keeps to
// itself**: it lets the channel go, so the next launch finds no owner and
// opens a window of its own — which is how a second or a third window is made
// on purpose. Unlocked, it asks for the channel back; while another window
// holds it (one opened while this one was locked) the answer is no, and the
// padlock says so, and it asks again when the window is used, which takes the
// channel once that other window has gone. Not remembered across launches:
// every launch starts as the default.
//
// Shared by both applications: the bar is theirs, the button and its states
// are this.

const SVG = 'http://www.w3.org/2000/svg';

let locked = false;
let button = null;
let lastAsk = 0;

/// The padlock, shut or open: a body and a shackle.
function icon(shut) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('aria-hidden', 'true');
    const body = document.createElementNS(SVG, 'rect');
    body.setAttribute('x', '3'); body.setAttribute('y', '7');
    body.setAttribute('width', '10'); body.setAttribute('height', '7');
    body.setAttribute('rx', '1.5');
    body.setAttribute('fill', 'currentColor');
    const shackle = document.createElementNS(SVG, 'path');
    shackle.setAttribute('d', shut ? 'M5 7V5a3 3 0 0 1 6 0v2' : 'M5 7V5a3 3 0 0 1 5.8-1');
    shackle.setAttribute('fill', 'none');
    shackle.setAttribute('stroke', 'currentColor');
    shackle.setAttribute('stroke-width', '1.6');
    svg.append(body, shackle);
    return svg;
}

function holds() {
    return !!(typeof bro !== 'undefined' && bro.app && bro.app.singleInstance);
}

/// Which of the three it is: `here` (files opened elsewhere come to this
/// window), `locked` (this window keeps to itself), `elsewhere` (unlocked, but
/// another window has them until it closes).
export function state() {
    if (locked) return 'locked';
    return holds() ? 'here' : 'elsewhere';
}

const TITLES = {
    here: 'Files you open from outside come to this window. Click to keep this window to itself, so the next one opens a window of its own.',
    locked: 'This window keeps to itself: a file you open from outside opens another window. Click to take them here again.',
    elsewhere: 'Another window is taking files you open from outside; this one will when that window closes. Click to keep this one to itself.',
};

function draw() {
    if (!button) return;
    const s = state();
    button.replaceChildren(icon(s === 'locked'));
    button.title = TITLES[s];
    button.setAttribute('data-state', s);
    button.classList.toggle('on', s === 'locked');
    button.classList.toggle('dim', s === 'elsewhere');
}

/// Lock or unlock. Returns the new state.
export function toggle() {
    if (typeof bro === 'undefined' || !bro.app) return state();
    if (locked) {
        locked = false;
        if (bro.app.claimInstance) bro.app.claimInstance();
    } else {
        locked = true;
        if (bro.app.releaseInstance) bro.app.releaseInstance();
    }
    draw();
    return state();
}

/// Unlocked and not holding: ask again, at most every two seconds, so a window
/// takes the channel once the one that had it has closed.
function askAgain() {
    if (locked || holds() || typeof bro === 'undefined' || !bro.app || !bro.app.claimInstance) return;
    const now = Date.now();
    if (now - lastAsk < 2000) return;
    lastAsk = now;
    bro.app.claimInstance();
    draw();
}

/// Put the padlock in `button` and listen for handed-over launches.
/// `onFiles(paths)` gets each launch's files, made absolute against the
/// directory it was started from.
export function install(btn, onFiles) {
    button = btn;
    if (button) button.addEventListener('click', (e) => { e.preventDefault(); toggle(); });
    window.addEventListener('focus', askAgain);
    document.addEventListener('pointerdown', askAgain, true);
    draw();
    if (typeof bro === 'undefined' || !bro.app || !bro.app.addEventListener) return;
    bro.app.addEventListener('instance', (e) => {
        const paths = Array.from(e.argv || [], String)
            .filter((a) => a && a !== '--new-instance')
            .map((a) => absolute(a, e.cwd || ''));
        if (paths.length) onFiles(paths);
    });
}

function absolute(p, cwd) {
    if (/^([A-Za-z]:[\\/]|[\\/])/.test(p) || !cwd) return p;
    return `${cwd.replace(/[\\/]+$/, '')}/${p}`;
}
