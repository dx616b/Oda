import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/guide.js', import.meta.url), 'utf8');

function fakeEl(tag, cls, text) {
    const e = { tag, className: cls || '', textContent: text, children: [] };
    Object.defineProperty(e, 'innerHTML', { set: () => { e.children.length = 0; }, get: () => '' });
    e.appendChild = c => { e.children.push(c); return c; };
    e.classList = {
        add: n => { if (!e.className.split(' ').includes(n)) e.className = (e.className + ' ' + n).trim(); },
        remove: n => { e.className = e.className.split(' ').filter(x => x && x !== n).join(' '); },
        toggle: (n, on) => e.classList[on ? 'add' : 'remove'](n)
    };
    return e;
}

function setup({ stored = null } = {}) {
    const listeners = {};
    const timeouts = new Map();
    let nextId = 0;
    const store = {};
    if (stored) store['arn0.guide.v1'] = JSON.stringify(stored);
    const state = { view: 'home', rearranging: false, saver: false, shelf: 'consoles' };
    const prefs = { appearance: { a: 1 }, home: [], quickPicks: [], music: {}, wallpaper: {} };
    const toasts = [];
    const stage = { getBoundingClientRect: () => ({ top: 0, width: 1920 }), offsetWidth: 1920, offsetHeight: 1080 };
    const card = fakeEl('div', 'guide hidden');
    card.offsetHeight = 200;
    state.focusRect = null;
    const ctx = vm.createContext({
        document: {
            hidden: false,
            querySelector: () => (state.focusRect ? { getBoundingClientRect: () => state.focusRect } : null),
            addEventListener: (name, fn) => { listeners['document:' + name] = fn; }
        },
        localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
        setTimeout: fn => { timeouts.set(++nextId, fn); return nextId; },
        clearTimeout: id => timeouts.delete(id),
        setInterval: () => ++nextId,
        clearInterval: () => {},
        UI: {
            KEY: { LEFT: 37, ENTER: 13 }, $: id => (id === 'stage' ? stage : card), el: fakeEl, toast: m => toasts.push(m),
            current: () => state.view, show: name => { state.view = name; }, back: () => { state.view = 'home'; },
            focusOn: target => { state.focusRestored = target; },
            menu: (title, options, opts) => { state.menu = { title, options, opts }; state.view = 'menu'; }
        },
        Prefs: { get: () => prefs },
        Home: {
            isRearranging: () => state.rearranging, tvMode: () => false,
            shelfMode: () => state.shelf, setShelfMode: m => { state.shelf = m; }
        },
        Screensaver: { isOpen: () => state.saver, isMenuOpen: () => !!state.saverMenu, open: () => { state.saver = true; state.view = 'screensaver'; } }
    });
    ctx.window = ctx;
    ctx.addEventListener = (name, fn) => { listeners[name] = fn; };
    vm.runInContext(source, ctx);
    ctx.Guide.init();
    function key(code, extra = {}) {
        const e = { keyCode: code, repeat: false, prevented: false, stopped: false, target: {},
            preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
        listeners.keydown(e);
        return e;
    }
    function listenersUp(code, extra = {}) {
        const e = { keyCode: code, target: {}, prevented: false, stopped: false,
            preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
        listeners.keyup(e);
        return e;
    }
    function fireTimers() {
        const queued = [...timeouts.values()];
        timeouts.clear();
        queued.forEach(fn => fn());
    }
    function settle() {
        ctx.Guide.check();
        const queued = [...timeouts.values()];
        timeouts.clear();
        queued.forEach(fn => fn());
    }
    return {
        Guide: ctx.Guide, state, prefs, card, store, toasts, key, settle, listenersUp, fireTimers,
        blur: () => listeners.blur(),
        hideDocument: () => { ctx.document.hidden = true; listeners['document:visibilitychange'](); }
    };
}

const ids = g => g.steps.map(s => s.id);
const stepIndex = (g, id) => ids(g).indexOf(id);
function goTo(f, id) {
    f.Guide.start(stepIndex(f.Guide, id));
    f.settle();
}
function stepText(f) { return f.card.children.map(c => c.textContent).filter(Boolean).join('|'); }

test('every step has a way to finish and ids are unique', () => {
    const { Guide } = setup();
    assert.equal(new Set(ids(Guide)).size, Guide.steps.length);
    for (const s of Guide.steps) assert.ok(s.info || s.watch || s.done, s.id);
});

test('first launch asks instead of starting; yes starts the tour', () => {
    const f = setup();
    f.Guide.maybeStart();
    assert.equal(f.Guide.isActive(), false, 'nothing changes before an answer');
    assert.equal(f.state.menu.title, 'Take a quick tour?');
    assert.deepEqual([...f.state.menu.options.map(o => o.label)], ['Start the tour', 'No thanks']);
    assert.equal(f.store['arn0.guide.v1'], undefined, 'no state saved until answered');
    f.state.view = 'home';
    f.state.menu.options[0].run();
    assert.equal(f.Guide.isActive(), true);
    assert.match(stepText(f), /Welcome to Arn0\+/);
    assert.match(stepText(f), /press Back on Home to skip/);
    assert.doesNotMatch(stepText(f), /hold Back/);
});

test('No thanks and Back both decline for good, with a pointer to the replay', () => {
    for (const decline of [m => m.options[1].run(), m => m.opts.onCancel()]) {
        const f = setup();
        f.Guide.maybeStart();
        decline(f.state.menu);
        assert.equal(f.Guide.isActive(), false);
        assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { done: true });
        assert.match(f.toasts[0], /How Arn0\+ works/);
        const later = setup({ stored: JSON.parse(f.store['arn0.guide.v1']) });
        later.Guide.maybeStart();
        assert.equal(later.state.menu, undefined, 'never asked again');
    }
});

test('the offer waits for Home, and finished or in-progress tours are not offered again', () => {
    const away = setup();
    away.state.view = 'settings';
    away.Guide.maybeStart();
    assert.equal(away.state.menu, undefined);
    assert.equal(away.store['arn0.guide.v1'], undefined, 'asked again next launch');

    const done = setup({ stored: { done: true } });
    done.Guide.maybeStart();
    assert.equal(done.state.menu, undefined);
    assert.equal(done.Guide.isActive(), false);

    const resume = setup({ stored: { step: 3 } });
    resume.Guide.maybeStart();
    assert.equal(resume.state.menu, undefined, 'already said yes: no second question');
    assert.equal(resume.Guide.isActive(), true);
    assert.match(stepText(resume), /Step 4 of/);
});

test('OK on an info step is consumed and advances once', () => {
    const f = setup();
    f.Guide.start(0);
    const e = f.key(13);
    assert.equal(e.prevented && e.stopped, true);
    assert.match(stepText(f), /Move around/);
    assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { step: 1 });
});

test('Move around needs four arrow presses on Home; Settings step needs the Settings view', () => {
    const f = setup();
    goTo(f, 'move');
    for (const k of [37, 39, 40]) f.key(k);
    f.settle();
    assert.match(stepText(f), /Move around/);
    f.key(38);
    f.settle();
    f.settle(); // completion delay, then the next step
    assert.match(stepText(f), /Open Settings/);
    f.settle();
    assert.match(stepText(f), /Open Settings/);
    f.state.view = 'settings';
    f.settle();
    f.settle();
    assert.match(stepText(f), /built-in guide/);
});

test('Help step needs help opened and then a return to the Settings list', () => {
    const f = setup();
    goTo(f, 'help');
    f.state.view = 'settings';
    f.settle();
    assert.match(stepText(f), /built-in guide/);
    f.state.view = 'help-detail';
    f.settle();
    f.state.view = 'settings';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Change a setting/);
});

test('pref-driven steps finish only when their own pref changes', () => {
    const f = setup();
    goTo(f, 'change');
    f.prefs.wallpaper.mode = 'off';
    f.settle();
    assert.match(stepText(f), /Change a setting/);
    f.prefs.appearance.a = 2;
    f.settle();
    f.settle();
    assert.match(stepText(f), /Pick up a tile/);
});

test('rearranging: Place needs a lifted tile to be put down', () => {
    const f = setup();
    goTo(f, 'pickup');
    f.settle();
    assert.match(stepText(f), /Pick up a tile/);
    f.state.rearranging = true;
    f.settle();
    f.settle();
    assert.match(stepText(f), /Place it/);
    f.settle();
    assert.match(stepText(f), /Place it/);
    f.state.rearranging = false;
    f.settle();
    f.settle();
    assert.match(stepText(f), /All apps/);
});

test('All apps step finishes on a Home change or after visiting All apps', () => {
    const f = setup();
    goTo(f, 'all');
    f.state.view = 'all';
    f.settle();
    assert.match(stepText(f), /All apps/);
    f.state.view = 'home';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Quick picks/);
});

test('Quick picks: the user chooses the shelf themselves, then adds a shortcut', () => {
    const f = setup();
    goTo(f, 'shelf');
    assert.equal(f.state.shelf, 'consoles', 'the tour never switches the shelf for the user');
    assert.match(stepText(f), /Choose Quick picks/);
    f.settle();
    assert.match(stepText(f), /Choose Quick picks/);
    f.state.shelf = 'quick';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
    f.prefs.quickPicks = [{ type: 'radio' }];
    f.settle();
    f.settle();
    assert.match(stepText(f), /The top row/);
});

test('top row step watches its own setting; Music & Radio is safe to continue while offline', () => {
    const f = setup();
    f.prefs.homeHeader = { music: { visible: true } };
    goTo(f, 'toprow');
    assert.match(stepText(f), /Top Home layout/);
    f.prefs.music.enabled = true; // a music change must not count for the top-row step
    f.settle();
    assert.match(stepText(f), /The top row/);
    f.prefs.homeHeader.music.visible = false;
    f.settle();
    f.settle();
    assert.match(stepText(f), /Music & Radio/);
    assert.match(stepText(f), /internet radio needs a connection/);
    assert.doesNotMatch(stepText(f), /switched on/);
    f.key(13);
    assert.match(stepText(f), /Background/);
});

test('the shelf step is never skipped: if Quick picks is already chosen the user still opens Settings and returns', () => {
    const f = setup();
    f.state.shelf = 'quick';
    goTo(f, 'shelf');
    assert.match(stepText(f), /already Quick picks/);
    f.settle();
    assert.match(stepText(f), /already Quick picks/, 'waits for the user');
    f.state.view = 'settings';
    f.settle();
    assert.match(stepText(f), /already Quick picks/, 'still waiting while in Settings');
    f.state.view = 'home';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
});

test('after choosing Quick picks in Settings the next step asks to go back to Home first', () => {
    const f = setup();
    goTo(f, 'shelf');
    f.state.view = 'settings';
    f.state.shelf = 'quick';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Back to Home/);
    f.state.view = 'home';
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
});

test('a step that starts from Home first asks to go Back to Home, and only then begins', () => {
    const f = setup();
    goTo(f, 'all');
    f.state.view = 'all';
    f.prefs.home = [{ id: 'x' }]; // the user added an app and is still in All apps
    f.settle();
    f.settle();
    assert.match(stepText(f), /Back to Home/);
    f.settle();
    assert.match(stepText(f), /Back to Home/, 'still waiting while away from Home');
    f.state.view = 'home';
    f.settle();
    assert.match(stepText(f), /Choose Quick picks/);
});

test('changes made while away from Home do not count for the step that starts afterwards', () => {
    const f = setup();
    f.state.view = 'all';
    f.Guide.start(f.Guide.steps.findIndex(s => s.id === 'quick'));
    assert.match(stepText(f), /Back to Home/);
    f.prefs.quickPicks = [{ type: 'radio' }]; // changed during the detour
    f.settle();
    f.settle();
    assert.match(stepText(f), /Back to Home/);
    f.state.view = 'home';
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/, 'the step starts fresh after returning');
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/, 'the earlier change is not counted');
});

test('Back-to-Home prompt returns to Home and starts the step there', () => {
    const f = setup();
    f.state.view = 'all';
    f.Guide.start(f.Guide.steps.findIndex(s => s.id === 'quick'));
    assert.match(stepText(f), /Back to Home/);
    assert.equal(f.key(10009).stopped, true);
    f.listenersUp(10009);
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
});

test('screen saver steps: pick a source from the saver menu, then use it and leave; Finish ends the tour', () => {
    const f = setup();
    goTo(f, 'saver-start');
    f.key(13);
    assert.equal(f.state.saver, true);
    assert.match(stepText(f), /Pick pictures for the screen saver/);
    f.settle();
    assert.match(stepText(f), /Pick pictures/, 'waits for a choice');
    f.prefs.wallpaper.liveProvider = 'nasa';
    f.settle();
    f.settle();
    assert.match(stepText(f), /In the screen saver/);
    f.settle();
    f.state.saver = false;
    f.state.view = 'home';
    f.settle();
    f.settle();
    assert.match(stepText(f), /You know the launcher/);
    f.key(13);
    assert.equal(f.Guide.isActive(), false);
    assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { done: true });
    assert.equal(f.toasts.length, 1);
});

test('with the background Off the saver step says so and needs a real choice, not just opening the menu', () => {
    const f = setup();
    f.prefs.wallpaper.mode = 'off';
    goTo(f, 'saver-start');
    f.key(13);
    assert.match(stepText(f), /background is Off, so there are no pictures yet/);
    f.state.saverMenu = true;
    f.settle();
    f.state.saverMenu = false; // opened and closed without choosing
    f.settle();
    f.settle();
    assert.match(stepText(f), /Pick pictures/);
    f.prefs.wallpaper.mode = 'live';
    f.prefs.wallpaper.liveProvider = 'bing';
    f.settle();
    f.settle();
    assert.match(stepText(f), /In the screen saver/);
});

test('with pictures already set, opening and closing the saver menu is enough', () => {
    const f = setup();
    goTo(f, 'saver-start');
    f.key(13);
    assert.doesNotMatch(stepText(f), /background is Off/);
    f.state.saverMenu = true;
    f.settle();
    f.state.saverMenu = false;
    f.settle();
    f.settle();
    assert.match(stepText(f), /In the screen saver/);
});

test('Back on Home skips a step; holding Left opens tour options', () => {
    const quick = setup();
    goTo(quick, 'move');
    assert.equal(quick.key(10009).stopped, true, 'Back is intercepted before TV-level exit');
    assert.equal(quick.listenersUp(10009).stopped, true);
    assert.match(stepText(quick), /Open Settings/, 'a Back tap skips the Home step');

    const heldBack = setup();
    goTo(heldBack, 'move');
    assert.equal(heldBack.key(10009).stopped, true);
    assert.equal(heldBack.key(10009, { repeat: false }).stopped, true, 'held Back repeats are also captured');
    assert.equal(heldBack.state.menu, undefined, 'Back is not the tour-options hold key');
    heldBack.listenersUp(10009);
    assert.match(stepText(heldBack), /Open Settings/);

    const shortLeft = setup();
    goTo(shortLeft, 'move');
    assert.equal(shortLeft.key(37).stopped, false, 'Left navigation is immediate');
    shortLeft.listenersUp(37);
    shortLeft.fireTimers();
    assert.equal(shortLeft.state.menu, undefined, 'a short Left does not open tour options');

    const heldLeft = setup();
    goTo(heldLeft, 'move');
    heldLeft.state.focusRect = { top: 100, bottom: 200 };
    assert.equal(heldLeft.key(37).stopped, false, 'the initial Left is handled immediately');
    heldLeft.fireTimers();
    assert.equal(heldLeft.state.menu.title, 'Guided tour');
    assert.ok(heldLeft.state.focusRestored, 'holding Left restores the Home focus before opening options');
    assert.equal(heldLeft.key(37, { repeat: false }).stopped, true, 'held Left repeats are swallowed after opening options');
    heldLeft.listenersUp(37);
    assert.deepEqual([...heldLeft.state.menu.options.map(o => o.label)], ['Keep going', 'Skip this step', 'End tour']);
});

test('held tour keys reset when the app blurs or is hidden', () => {
    const blur = setup();
    goTo(blur, 'move');
    blur.key(37);
    blur.blur();
    blur.fireTimers();
    assert.equal(blur.state.menu, undefined, 'a pending hold must not open the menu after blur');
    blur.key(37);
    blur.fireTimers();
    assert.equal(blur.state.menu.title, 'Guided tour', 'a new hold still works after blur');

    const hidden = setup();
    goTo(hidden, 'move');
    hidden.key(37);
    hidden.hideDocument();
    hidden.fireTimers();
    assert.equal(hidden.state.menu, undefined, 'a pending hold must not open while hidden');

    const back = setup();
    goTo(back, 'move');
    back.key(10009);
    back.blur();
    back.state.view = 'settings';
    back.key(10009);
    back.listenersUp(10009);
    assert.equal(back.state.view, 'home', 'Back after blur uses the current view, not stale key state');
    assert.match(stepText(back), /Move around/, 'the stale Home Back must not skip the step');
});

test('a short Back in a subview navigates back, while typing is left alone', () => {
    const f = setup();
    goTo(f, 'move');
    f.state.view = 'settings';
    assert.equal(f.key(10009).stopped, true, 'initial event is prevented from closing the TV app');
    f.listenersUp(10009);
    assert.equal(f.state.view, 'home', 'short Back is routed through the launcher');
    assert.equal(f.key(10009, { target: { tagName: 'INPUT' } }).stopped, false, 'typing is left alone');
});

test('Left-hold menu: Skip advances, End tour ends, and info steps can also be skipped', () => {
    const f = setup();
    goTo(f, 'move');
    f.key(37);
    f.fireTimers();
    f.listenersUp(37);
    f.state.view = 'home';
    f.state.menu.options[1].run();
    assert.match(stepText(f), /Open Settings/);

    f.key(37);
    f.fireTimers();
    f.listenersUp(37);
    f.state.menu.options[2].run();
    assert.equal(f.Guide.isActive(), false);
    assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { done: true });

    const g = setup();
    g.Guide.start(0);
    g.key(37);
    g.fireTimers();
    g.listenersUp(37);
    assert.deepEqual([...g.state.menu.options.map(o => o.label)], ['Keep going', 'Skip this step', 'End tour']);
});

test('Left-hold options do not stack over menus; other keys cancel a pending hold', () => {
    const f = setup();
    goTo(f, 'move');
    f.state.view = 'menu';
    f.key(37);
    f.fireTimers();
    f.listenersUp(37);
    assert.equal(f.state.menu, undefined);
    f.state.view = 'home';
    f.key(37);
    f.key(40);
    f.fireTimers();
    assert.equal(f.state.menu, undefined);
});

test('OK belongs to an open menu: on an info step it picks the menu option instead of continuing', () => {
    const f = setup();
    f.Guide.start(0);
    f.key(37);
    f.fireTimers();
    f.listenersUp(37);
    assert.equal(f.state.view, 'menu');
    const ok = f.key(13);
    assert.equal(ok.stopped, false, 'the tour leaves OK to the menu');
    assert.match(stepText(f), /Welcome/, 'and does not advance');
    f.state.menu.options[2].run();
    assert.equal(f.Guide.isActive(), false, 'End tour works from the welcome step');
});

test('colour keys are not used by the tour', () => {
    const f = setup();
    goTo(f, 'move');
    for (const code of [403, 404]) assert.equal(f.key(code).stopped, false);
    assert.match(stepText(f), /Move around/);
    f.Guide.start(0);
    for (const code of [403, 404]) assert.equal(f.key(code).stopped, false);
    assert.match(stepText(f), /Welcome to Arn0\+/);
    assert.equal(f.Guide.isActive(), true);
});

test('keys are untouched while the tour is not running', () => {
    const f = setup();
    for (const code of [13, 403, 404]) {
        const e = f.key(code);
        assert.equal(e.prevented, false);
        assert.equal(e.stopped, false);
    }
});

test('the card moves to whichever side leaves the highlighted element uncovered', () => {
    const f = setup();
    goTo(f, 'move');
    const top = () => f.card.className.split(' ').includes('guide-top');
    assert.equal(top(), false, 'no focus: stay at the bottom');
    f.state.focusRect = { top: 300, bottom: 500 };
    f.settle();
    assert.equal(top(), false, 'focus mid-screen clears the bottom band');
    f.state.focusRect = { top: 760, bottom: 960 };
    f.settle();
    assert.equal(top(), true, 'focus in the bottom band moves the card up');
    f.state.focusRect = { top: 100, bottom: 200 };
    f.settle();
    assert.equal(top(), false, 'focus near the top moves it back down');
    f.state.focusRect = { top: 0, bottom: 1080 };
    f.settle();
    assert.equal(top(), false, 'a tall element covering both bands keeps the card where it is');
});

test('steps with a fixed top position ignore focus', () => {
    const f = setup();
    goTo(f, 'saver');
    f.state.focusRect = { top: 100, bottom: 200 };
    f.settle();
    assert.ok(f.card.className.split(' ').includes('guide-top'));
});

test('the card sits above remote hints and the screensaver, below toast and busy', () => {
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    const z = selector => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return Number(css.match(new RegExp(escaped + ' \\{[^}]*z-index: (\\d+)'))[1]);
    };
    assert.ok(z('.guide') > z('.hints'));
    assert.ok(z('.guide') > z('.overlay'));
    assert.ok(z('.guide') > z('#screensaver'));
    assert.ok(z('#toast') > z('.guide'));
    assert.ok(z('#busy') > z('.guide'));
});
