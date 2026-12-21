import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/platform-probe.js', import.meta.url), 'utf8');
const experimental = readFileSync(new URL('../src/js/platform-probe-experimental.js', import.meta.url), 'utf8');
const render = readFileSync(new URL('../src/js/render-probe.js', import.meta.url), 'utf8');
function setup(tizen, timers = {}) {
    const logs = [];
    const toasts = [];
    let busy = 0;
    const ctx = vm.createContext({ tizen, DevLog: { log: message => logs.push(message) },
        UI: { busyShow: () => busy++, busyHide: () => busy--, toast: text => toasts.push(text) },
        setTimeout: timers.setTimeout || setTimeout,
        clearTimeout: timers.clearTimeout || clearTimeout,
        requestAnimationFrame() { assert.fail('loading diagnostic modules must not start benchmarks'); } });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return { ctx, logs, toasts, busy: () => busy };
}

test('platform probes register API and shared-storage actions without running at startup', () => {
    const f = setup();
    const actions = f.ctx.PlatformProbe.actions();
    assert.equal(actions.length, 5);
    assert.equal(actions[0].label, 'Platform probe: what APIs this TV exposes');
    assert.equal(actions[1].label, 'Test shared Documents read/write');
    assert.equal(actions[2].label, 'Test shared Downloads read/write');
    assert.equal(actions[3].label, 'Test private storage write (control)');
    assert.equal(actions[4].label, 'Test private temp storage (control)');
    assert.equal(f.logs.length, 0);
    assert.equal(f.busy(), 0);
    assert.doesNotMatch(source, /function tryScreenOff|power\.turnScreenOff\(/);
});

test('API inventory reports capabilities without invoking power-changing methods', () => {
    const f = setup({ power: { isScreenOn: () => true,
        turnScreenOff() { assert.fail('read-only action changed power'); },
        turnScreenOn() { assert.fail('read-only action changed power'); } },
        productinfo: { getRealModel: () => 'Test model' } });
    f.ctx.PlatformProbe.actions()[0].run();
    assert.ok(f.logs.some(line => line.includes('isScreenOn() -> true')));
    assert.ok(f.logs.some(line => line.includes('Test model')));
    assert.equal(f.busy(), 0);
    assert.match(f.toasts[0], /done/);
});

test('a throwing native API getter cannot leave the busy indicator stuck', () => {
    const native = {};
    Object.defineProperty(native, 'power', { get() { throw new Error('Permission denied'); } });
    const f = setup(native);
    assert.doesNotThrow(() => f.ctx.PlatformProbe.actions()[0].run());
    assert.equal(f.busy(), 0);
    assert.match(f.toasts[0], /incomplete/);
});

test('shared Documents probe creates, reads, and removes only a temporary marker file', async () => {
    let contents = '';
    let deleted = false;
    let createdName = '';
    let streamClosed = false;
    const file = {
        fullPath: 'documents/probe.tmp',
        openStream(mode, success, failure, encoding) {
            assert.equal(mode, 'w');
            assert.equal(encoding, 'UTF-8');
            success({ write(value) { contents = value; }, close() { streamClosed = true; } });
        },
        readAsText(success) { assert.equal(streamClosed, true); success(contents); }
    };
    const directory = {
        createFile(name) {
            assert.equal(arguments.length, 1, 'File.createFile is synchronous, not callback-based');
            assert.match(name, /^oda-migration-probe-/);
            createdName = name;
            return file;
        },
        resolve(name) {
            assert.equal(arguments.length, 1, 'File.resolve is synchronous');
            assert.equal(name, createdName);
            return file;
        },
        deleteFile(path, success) {
            assert.equal(path, file.fullPath, 'delete using the parent directory and full path');
            deleted = true;
            success();
        }
    };
    const tizen = { filesystem: { resolve(location, success, failure, mode) {
        assert.equal(location, 'documents');
        assert.equal(mode, 'rw');
        success(directory);
    } } };
    const f = setup(tizen);
    await f.ctx.PlatformProbe.actions()[1].run();
    assert.equal(contents, 'arn0-oda-storage-probe');
    assert.equal(deleted, true);
    assert.ok(f.logs.some(line => line.includes('documents read/write probe: PASS')));
    assert.equal(f.busy(), 0);
});

test('probe reports a synchronous createFile failure without waiting for a callback', async () => {
    const f = setup({ filesystem: { resolve(location, success) {
        success({ createFile() { throw { name: 'IOError', message: 'write denied' }; } });
    } } });
    await f.ctx.PlatformProbe.actions()[1].run();
    assert.ok(f.logs.some(line => line.includes('create temporary file (documents): IOError: write denied')));
    assert.equal(f.busy(), 0);
});

test('probe removes its marker through the parent directory after a write failure', async () => {
    let deleted = false;
    const file = {
        fullPath: 'documents/probe.tmp',
        openStream(mode, success, failure) { failure({ name: 'IOError', message: 'write failed' }); }
    };
    const f = setup({ filesystem: { resolve(location, success) {
        success({
            createFile() { return file; },
            resolve() { return file; },
            deleteFile(path, done) { assert.equal(path, file.fullPath); deleted = true; done(); }
        });
    } } });
    await f.ctx.PlatformProbe.actions()[1].run();
    assert.equal(deleted, true);
    assert.equal(f.busy(), 0);
    assert.ok(f.logs.some(line => line.includes('write failed')));
});

test('shared Documents probe logs the native resolve error for Lab diagnosis', async () => {
    const tizen = { filesystem: { resolve(location, success, failure) {
        failure({ name: 'NotFoundError', message: 'PlatformError' });
    } } };
    const f = setup(tizen);
    await f.ctx.PlatformProbe.actions()[1].run();
    assert.ok(f.logs.some(line => line.includes('resolve documents (rw): NotFoundError: PlatformError')));
    assert.equal(f.busy(), 0);
    assert.match(f.toasts[0], /see Lab log/);
});

test('shared Documents probe times out a native call and releases the Lab busy state', async () => {
    const tizen = { filesystem: { resolve() {} } };
    const f = setup(tizen, {
        setTimeout(callback) { queueMicrotask(callback); return 1; },
        clearTimeout() {}
    });
    await f.ctx.PlatformProbe.actions()[1].run();
    assert.ok(f.logs.some(line => line.includes('resolve documents (rw): starting')));
    assert.ok(f.logs.some(line => line.includes('timed out after 15 seconds')));
    assert.equal(f.busy(), 0);
});

test('local experimental module adds its action separately; render module stays idle until selected', () => {
    const f = setup();
    vm.runInContext(experimental, f.ctx);
    assert.equal(f.ctx.PlatformProbe.actions().length, 6);
    assert.match(f.ctx.PlatformProbe.actions()[5].label, /screen off/);
    vm.runInContext(render, f.ctx);
    assert.ok(f.ctx.RenderProbe.actions().some(action => action.label.includes('environment and CSS support')));
    assert.equal(f.logs.length, 0);
    assert.equal(f.busy(), 0);
});
