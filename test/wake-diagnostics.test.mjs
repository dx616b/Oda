import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/js/wake-diagnostics.js', import.meta.url), 'utf8');
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

class Events {
    constructor() { this.listeners = {}; }
    addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
    removeEventListener(type, fn) {
        this.listeners[type] = (this.listeners[type] || []).filter(item => item !== fn);
    }
    fire(type, event = {}) { (this.listeners[type] || []).slice().forEach(fn => fn(event)); }
    count() { return Object.values(this.listeners).reduce((sum, list) => sum + list.length, 0); }
}

function setup() {
    const logs = [];
    const document = new Events();
    const window = new Events();
    document.hidden = false;
    document.visibilityState = 'visible';
    document.hasFocus = () => true;
    let brightness = 80;
    let displayChange = null;
    let appEvents = null;
    let setters = 0;
    let timerId = 0;
    const intervals = new Map();
    const timeouts = new Map();
    const tizenApp = {
        addEventListener(type, fn) { (appEvents || (appEvents = {}))[type] = fn; },
        removeEventListener(type) { if (appEvents) delete appEvents[type]; }
    };
    const ctx = vm.createContext({
        document, window, Date, Promise, JSON, Object, String, Number,
        setTimeout(fn, ms) { timeouts.set(++timerId, { fn, ms }); return timerId; },
        clearTimeout(id) { timeouts.delete(id); },
        setInterval(fn, ms) { intervals.set(++timerId, { fn, ms }); return timerId; },
        clearInterval(id) { intervals.delete(id); },
        DevLog: { log: (message, data) => logs.push({ message, data }) },
        UI: { toast: message => logs.push({ message: 'toast: ' + message }) },
        ScreenOff: { probeDisplayState: () => logs.push({ message: 'display-state probe requested' }) },
        tizen: {
            systeminfo: {
                getPropertyValue(aspect, success) {
                    assert.equal(aspect, 'DISPLAY');
                    success({ brightness, screenWidth: 1920, screenHeight: 1080 });
                },
                addPropertyValueChangeListener(aspect, fn) { assert.equal(aspect, 'DISPLAY'); displayChange = fn; return 42; },
                removePropertyValueChangeListener(id) { assert.equal(id, 42); displayChange = null; }
            },
            power: { isScreenOn: () => true, setScreenBrightness() { setters++; } },
            application: { getCurrentApplication: () => tizenApp }
        },
        webapis: { tvdisplaycontrol: { getScreenBrightness: success => success(brightness), setScreenBrightness() { setters++; } } }
    });
    ctx.window = Object.assign(window, { tizen: ctx.tizen, webapis: ctx.webapis, ScreenOff: ctx.ScreenOff });
    vm.runInNewContext(source, ctx);
    return {
        logs, document, window, intervals, timeouts, ctx,
        action: ctx.window.WakeDiagnostics.actions()[0],
        changeBrightness(value) { brightness = value; if (displayChange) displayChange({ brightness, screenWidth: 1920, screenHeight: 1080 }); },
        appEvents: () => appEvents,
        displayChange: () => displayChange,
        setters: () => setters
    };
}

test('Lab wake diagnostics logs key, visibility, page lifecycle, DISPLAY brightness and direct query without setters', () => {
    const f = setup();
    assert.match(f.action.label, /wake \+ display diagnostics/i);
    f.action.run();
    f.document.fire('keydown', { key: 'Wake', code: 'WakeUp', keyCode: 0xE3, repeat: false });
    f.document.hidden = true;
    f.document.visibilityState = 'hidden';
    f.document.fire('visibilitychange');
    f.window.fire('blur');
    f.window.fire('pageshow');
    f.changeBrightness(0);
    [...f.intervals.values()][0].fn();
    const messages = f.logs.map(item => item.message);
    assert.ok(messages.some(message => /armed/.test(message)));
    assert.ok(messages.some(message => /API inventory/.test(message)));
    assert.ok(f.logs.some(item => item.data && item.data.api === 'tizen.tvdisplaycontrol'));
    assert.ok(messages.some(message => /key down/.test(message)));
    assert.ok(messages.some(message => /visibilitychange/.test(message)));
    assert.ok(messages.some(message => /window blur/.test(message)));
    assert.ok(messages.some(message => /window pageshow/.test(message)));
    assert.ok(messages.some(message => /DISPLAY event/.test(message)));
    assert.ok(messages.some(message => /API value changed/.test(message)));
    assert.ok(messages.includes('display-state probe requested'));
    assert.equal(f.setters(), 0, 'diagnostics do not change brightness or screen state');
    f.action.run();
    assert.ok(f.logs.some(item => /stopped/.test(item.message)));
    assert.equal(f.document.count(), 0);
    assert.equal(f.window.count(), 0);
    assert.equal(f.intervals.size, 0);
    assert.equal(f.displayChange(), null);
});

test('key-resume test holds photo changes while screenIsOff, then releases and forces an immediate advance on a received key', () => {
    const f = setup();
    const action = f.ctx.window.WakeDiagnostics.actions()[1];
    assert.match(action.label, /arm key-resume photo test/i);
    action.run();
    action.run();
    assert.equal(f.ctx.window.WakeDiagnostics.pausePhotosWhileOff(true), true, 're-selecting cannot cancel the armed test');
    assert.equal(f.ctx.window.WakeDiagnostics.pausePhotosWhileOff(false), false);
    assert.equal(f.ctx.window.WakeDiagnostics.onScreenOffKey(10009), true);
    assert.equal(f.ctx.window.WakeDiagnostics.pausePhotosWhileOff(true), false);
    f.ctx.window.WakeDiagnostics.photoAdvanceRequested();
    const messages = f.logs.map(item => item.message);
    assert.ok(messages.some(message => /photo rotation held while screenIsOff/.test(message)));
    assert.ok(messages.some(message => /photo advance requested after screen-off key/.test(message)));
    f.ctx.window.WakeDiagnostics.stop('test-cleanup');
});

test('wake diagnostics action appears only in a local dev build', () => {
    const home = read('src/js/home.js');
    assert.match(home, /localDiagnostics && window\.WakeDiagnostics/);
    assert.match(home, /localDiagnostics && window\.ScreenOff && ScreenOff\.probeDisplayState/);
    const html = read('src/index.html');
    assert.ok(html.indexOf('js/wake-diagnostics.js') > html.indexOf('js/screen-off.js'));
    assert.ok(html.indexOf('js/wake-diagnostics.js') < html.indexOf('js/home.js'));
});
