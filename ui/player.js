// The player: ffmpeg-bro opened with one file, to watch it.
//
// Somebody who makes this the program their videos open with double-clicks a
// file to see it, and the editor around the picture — the spine, the
// inspector, the timeline, a document called "Untitled" with an unsaved dot —
// is all in the way of that. So a launch with exactly one media file (no
// document, not a batch) comes up as a player: the picture, the scrub bar and
// the transport, playing.
//
// **It is the same edit underneath, shown less.** The clip is an ordinary clip
// on an ordinary timeline; `body.player` hides the editing chrome and the keys
// that edit are inert. `Edit` (or E) takes it all back, with the timeline
// fitted and the clip's waveform and filmstrip read then, because a player
// spends no disk or CPU on pictures of the file nobody is looking at.
//
// **Opening the file is not an edit.** The document stays unmodified, so
// closing the window asks nothing — there is nothing to lose: opening the file
// again is the same state.
//
// **The file plays itself.** `transport.setDirect` keeps playback on the clip's
// own element instead of a render of the edit, which for one clip filling the
// canvas is the same picture by a filter graph.

import { transport, play, pause, togglePlay, setDirect } from './transport.js';
import { project, hasPicture } from './project.js';
import { analyzeClip, hold as holdAnalysis } from './analysis.js';
import { showProperties } from './inspector.js';
import * as viewer from './viewer.js';
import * as timeline from './timeline.js';

let on = false;
let hooks = {};
let titleBefore = '';
let unread = [];          // clips whose analysis waits for the editor
let hoverTimer = 0;

export const active = () => on;

/// `hooks.fullscreen()` toggles fullscreen; `hooks.isFullscreen()` says whether
/// it is on.
export function initPlayer(h) {
    hooks = h || {};
    const viewerEl = document.getElementById('viewer');
    // A click on the picture is play / pause and a double click is fullscreen,
    // as in every player. The single click waits out a double click's second
    // press, or a double click would also start and stop playback.
    let clickTimer = 0;
    viewerEl.addEventListener('click', (e) => {
        if (!on || e.button !== 0) return;
        e.stopPropagation();
        clearTimeout(clickTimer);
        clickTimer = setTimeout(togglePlay, 220);
    }, true);
    viewerEl.addEventListener('dblclick', (e) => {
        if (!on) return;
        e.stopPropagation();
        clearTimeout(clickTimer);
        if (hooks.fullscreen) hooks.fullscreen();
    }, true);
    // Pressed on the picture, nothing else happens: the editor reads a press
    // there as selecting or dragging a clip.
    viewerEl.addEventListener('pointerdown', (e) => { if (on) e.stopPropagation(); }, true);
    // In fullscreen the controls come up over the picture while the pointer
    // moves, and go after it stops.
    document.addEventListener('pointermove', () => {
        if (!on) return;
        document.body.classList.add('player-awake');
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => document.body.classList.remove('player-awake'), 2500);
    });
    const edit = document.getElementById('btn-edit');
    if (edit) edit.addEventListener('click', () => leave());
}

/// Come up as a player. Called before the file is opened, so the picture is
/// laid out at the player's size from its first frame.
export function enter() {
    if (!on) titleBefore = document.title;
    on = true;
    document.body.classList.add('player');
    setDirect(true);
    holdAnalysis(true);
    unread = [];
}

/// The file is open: name it, and keep its reading for the editor.
export function opened(clip, name) {
    if (!on) return;
    if (clip) unread.push(clip);
    const label = document.getElementById('player-name');
    if (label) label.textContent = name || '';
    // Sound and no picture: the name where the picture would be, and the
    // level meter beside it, rather than a black window playing.
    const sound = !!clip && !hasPicture(clip);
    document.body.classList.toggle('player-sound', sound);
    if (sound) {
        let card = document.getElementById('player-card');
        if (!card) {
            card = document.createElement('div');
            card.id = 'player-card';
            document.getElementById('viewer').appendChild(card);
        }
        card.textContent = name || '';
    }
    document.title = name ? `${name} — ffmpeg-bro` : titleBefore;
    viewer.layout();
}

/// Start playing as soon as the picture can: `play()` asked of an element that
/// is not open yet is dropped, so this asks on each frame until it is.
export function startWhenReady(limitMs = 10000) {
    const until = Date.now() + limitMs;
    const tryPlay = () => {
        if (!on || Date.now() > until) return;
        const c = project.clips[0];
        const ready = c && (!c.video || c.video.readyState >= 2);
        if (ready) {
            play();
            if (!c.video || !c.video.paused) return;
        }
        requestAnimationFrame(tryPlay);
    };
    requestAnimationFrame(tryPlay);
}

/// The editor, with everything the player left out.
export function leave() {
    if (!on) return;
    const wasPlaying = transport.playing;
    if (wasPlaying) pause();
    on = false;
    document.body.classList.remove('player', 'player-awake', 'player-sound');
    if (hooks.isFullscreen && hooks.isFullscreen() && hooks.fullscreen) hooks.fullscreen();
    setDirect(false);
    holdAnalysis(false);
    document.title = titleBefore || document.title;
    for (const c of unread) if (project.clips.includes(c)) analyzeClip(c);
    unread = [];
    requestAnimationFrame(() => {
        viewer.layout();
        timeline.fitView();
        showProperties();
        if (wasPlaying) play();
    });
}

/// A key in the player. True when it was the player's; every other key is
/// swallowed, because the editor's keys edit — Delete removed the clip, S split
/// it — and there is no edit on screen to see them do it.
export function key(e, acts) {
    const k = e.key;
    switch (k) {
        case ' ': case 'k': case 'K': togglePlay(); return true;
        case 'ArrowLeft':  acts.seekBy(e.shiftKey ? -1 : -5); return true;
        case 'ArrowRight': acts.seekBy(e.shiftKey ? 1 : 5); return true;
        case 'j': case 'J': acts.seekBy(-10); return true;
        case 'l': case 'L': acts.seekBy(10); return true;
        case ',': acts.step(-1); return true;
        case '.': acts.step(1); return true;
        case 'ArrowUp':   acts.volumeBy(0.05); return true;
        case 'ArrowDown': acts.volumeBy(-0.05); return true;
        case 'm': case 'M': acts.mute(); return true;
        case 'f': case 'F': if (hooks.fullscreen) hooks.fullscreen(); return true;
        case 'Home': acts.seekTo(0); return true;
        case 'End':  acts.seekTo(Infinity); return true;
        case 'Escape': if (hooks.isFullscreen && hooks.isFullscreen() && hooks.fullscreen) hooks.fullscreen();
                       return true;
        case 'e': case 'E': leave(); return true;
        default: return true;
    }
}
