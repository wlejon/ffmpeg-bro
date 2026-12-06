// The context menu: what a right click (or Control-click on a Mac) opens over
// the thing it landed on.
//
// One menu for the whole application, so every one of them looks, opens, closes
// and is driven the same way: the graph's, the timeline's clips, lanes, ruler
// and track heads. An item is
//
//     { label, keys?, action, disabled?, checked?, items? }
//
// or the string '-' for a line between groups. `keys` is the shortcut that does
// the same thing, shown at the right edge — the menu is where a shortcut is
// learned, which is half of what a menu is for. `items` makes a submenu, opened
// beside its row. A disabled item stays in the menu, greyed: an action that
// cannot happen here is still worth knowing about, and a menu whose rows come
// and go is one nobody learns.
//
// Closed by choosing, by Escape, by a press anywhere outside it, and by opening
// another one.

let open = null;   // { menus, onOutside, onKey }: the open menu and its submenus

export function closeMenu() {
    if (!open) return;
    for (const m of open.menus) if (m.parentNode) m.parentNode.removeChild(m);
    document.removeEventListener('mousedown', open.onOutside, true);
    document.removeEventListener('keydown', open.onKey, true);
    open = null;
}

export function isMenuOpen() { return !!open; }

/// Open a menu at client point (x, y). Answers the menu element.
export function showMenu(x, y, items) {
    closeMenu();
    const state = { menus: [], onOutside: null, onKey: null };
    open = state;

    const trim = (depth) => {
        while (state.menus.length > depth) {
            const m = state.menus.pop();
            if (m.parentNode) m.parentNode.removeChild(m);
        }
    };
    const build = (list, px, py, depth) => {
        // A submenu replaces any deeper one already open from the same level.
        trim(depth);
        const menu = document.createElement('div');
        menu.className = 'ctx-menu';
        for (const item of list) {
            if (item === '-') {
                const sep = document.createElement('div');
                sep.className = 'ctx-sep';
                menu.appendChild(sep);
                continue;
            }
            const row = document.createElement('div');
            row.className = 'ctx-item' + (item.disabled ? ' disabled' : '') +
                            (item.items ? ' has-sub' : '');
            if (item.title) row.title = item.title;
            const check = document.createElement('span');
            check.className = 'ctx-check';
            check.textContent = item.checked ? '✓' : '';
            const label = document.createElement('span');
            label.className = 'ctx-label';
            label.textContent = item.label;
            const keys = document.createElement('span');
            keys.className = 'ctx-keys';
            keys.textContent = item.items ? '›' : (item.keys || '');
            row.appendChild(check);
            row.appendChild(label);
            row.appendChild(keys);
            const openSub = () => {
                const r = row.getBoundingClientRect();
                build(item.items, r.right - 2, r.top - 4, depth + 1);
            };
            row.addEventListener('mouseenter', () => {
                if (item.items && !item.disabled) openSub();
                else trim(depth + 1);
            });
            row.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (item.disabled) return;
                if (item.items) { openSub(); return; }
                closeMenu();
                item.action();
            });
            menu.appendChild(row);
        }
        menu.style.left = `${px}px`;
        menu.style.top = `${py}px`;
        document.body.appendChild(menu);
        state.menus.push(menu);
        // Kept inside the window: a menu opened near the right or bottom edge
        // opens the other way rather than running off it.
        const r = menu.getBoundingClientRect();
        const W = window.innerWidth, H = window.innerHeight;
        if (r.right > W) {
            // A submenu flips to the parent's left side; the top menu slides in.
            const left = depth ? state.menus[depth - 1].getBoundingClientRect().left - r.width + 2
                               : W - r.width - 4;
            menu.style.left = `${Math.max(0, left)}px`;
        }
        if (r.bottom > H) menu.style.top = `${Math.max(0, H - r.height - 4)}px`;
        return menu;
    };
    const root = build(items, x, y, 0);

    state.onOutside = (ev) => {
        if (state.menus.some((m) => m.contains(ev.target))) return;
        closeMenu();
    };
    state.onKey = (ev) => {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        closeMenu();
    };
    // Next turn: the press that opened it must not be the press that closes it.
    setTimeout(() => {
        if (open !== state) return;
        document.addEventListener('mousedown', state.onOutside, true);
        document.addEventListener('keydown', state.onKey, true);
    }, 0);
    return root;
}

/// The items a row's own controls make: each button as an item (its
/// `data-menu` label, else the word on it, else its tooltip when it is a
/// symbol: "▶" is "Listen"), each
/// checkbox as a checked item. Built from the controls, so a row's menu never
/// offers what the row itself would not.
export function controlsMenu(node) {
    const items = [];
    for (const b of node.querySelectorAll('button, input[type=checkbox]')) {
        if (b.tagName === 'INPUT') {
            items.push({ label: b.title || 'Include', checked: !!b.checked, action: () => b.click() });
            continue;
        }
        const text = b.textContent.trim();
        items.push({ label: b.dataset.menu || (/\w{2,}/.test(text) ? text : (b.title || text)),
                     title: b.title || '', disabled: !!b.disabled, action: () => b.click() });
    }
    return items;
}

/// The shortcut as this platform writes it: ⌘ and ⌫ on a Mac, Ctrl and
/// Backspace elsewhere. `mod` is the command key.
export function keyLabel(s) {
    const mac = typeof process !== 'undefined' && process.platform === 'darwin';
    if (!mac) return s.replace('Mod+', 'Ctrl+');
    return s.replace('Mod+', '⌘').replace('Shift+', '⇧').replace('Backspace', '⌫');
}
