// The question before an edit is thrown away.
//
// New and Open used to replace the document the moment they were pressed,
// modified or not — and undo starts over with the document it opens, so an
// hour's edit was one misplaced click from gone with nothing to bring it back.
//
// A sheet in the page rather than `confirm()`: the honest answers are three
// (save it, drop it, don't do this after all), and a native modal holds the
// script thread for as long as it is open. Shared by ffmpeg-bro and supercut,
// so it styles itself rather than leaning on either one's stylesheet.

import * as doc from './document.js';

let open = null;

/// Run `proceed` once the current edit is safe to lose: at once if nothing is
/// unsaved, else after asking. `what` names the act ("open another document").
/// Returns true when it ran at once, false when it asked (or was refused).
export function whenSaved(what, proceed) {
    if (!doc.isModified()) { proceed(); return true; }
    if (open) return false;
    ask(what, proceed);
    return false;
}

/// The same question when the window is closed (its close button, Cmd+Q): bro
/// fires `beforeunload` first, and a cancelled one keeps the app open until it
/// quits itself with `bro.quit()`, which is not asked again.
export function guardClose() {
    window.addEventListener('beforeunload', (e) => {
        if (!doc.isModified()) return;
        e.preventDefault();
        whenSaved('quit', () => bro.quit());
    });
}

/// Whether the sheet is up — for the keys that should not act under it.
export function asking() { return !!open; }

function ask(what, proceed) {
    const shade = document.createElement('div');
    shade.className = 'unsaved-shade';
    shade.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:9000;' +
        'background:rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center';
    const box = document.createElement('div');
    box.className = 'unsaved-sheet';
    box.style.cssText = 'background:#1e2128;border:1px solid #2f3540;border-radius:6px;' +
        'padding:18px 20px 14px;max-width:420px;color:#d8dbe2;font-size:13px;' +
        'box-shadow:0 8px 30px rgba(0,0,0,0.5)';
    const head = document.createElement('div');
    head.style.cssText = 'font-weight:600;font-size:14px;margin-bottom:6px';
    head.textContent = `Save the changes to ${doc.documentName()}?`;
    const body = document.createElement('div');
    body.style.cssText = 'color:#9aa0ab;margin-bottom:14px;line-height:1.4';
    body.textContent = `They are lost if you ${what} without saving` +
        (what === 'quit' ? '.' : ' — undo starts over with the next document.');
    const buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';

    const close = () => {
        if (shade.parentNode) shade.parentNode.removeChild(shade);
        document.removeEventListener('keydown', onKey, true);
        open = null;
    };
    const button = (label, f, primary, act) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.setAttribute('data-f', f);
        b.style.cssText = 'padding:5px 12px;border-radius:4px;cursor:pointer;font-size:13px;' +
            (primary ? 'background:#ff8c42;border:1px solid #ff8c42;color:#21160c'
                     : 'background:#262a33;border:1px solid #2f3540;color:#d8dbe2');
        b.addEventListener('click', (e) => { e.stopPropagation(); act(); });
        buttons.appendChild(b);
        return b;
    };
    const save = () => {
        close();
        let path = '';
        try { path = doc.saveHere(); } catch (e) { path = ''; }
        // A save dialog cancelled, or a write that failed, leaves the edit where
        // it was and the act not done — the one thing worse than asking is
        // asking, hearing "save", and dropping it anyway.
        if (path) proceed();
    };
    const drop = () => { close(); proceed(); };
    button("Don't save", 'unsaved-drop', false, drop);
    button('Cancel', 'unsaved-cancel', false, close);
    button('Save', 'unsaved-save', true, save);

    const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save(); }
        else e.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    shade.addEventListener('mousedown', (e) => { if (e.target === shade) close(); });

    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(buttons);
    shade.appendChild(box);
    document.body.appendChild(shade);
    open = shade;
}
