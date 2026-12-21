import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/oda-migration.js', import.meta.url), 'utf8');

function localStore(seed = {}) {
    const values = { ...seed };
    return {
        values,
        getItem(key) { return Object.hasOwn(values, key) ? values[key] : null; },
        setItem(key, value) { values[key] = String(value); },
        removeItem(key) { delete values[key]; }
    };
}

function copy(value) {
    return JSON.parse(JSON.stringify(value));
}

function createTransferChannel() {
    const pendingByPort = { 8130: null, 8132: null };
    const sourcePorts = [
        { role: 'arn0plus', kind: 'main', packageId: 'Arn0Lnchr0', port: 8130 },
        { role: 'arn0plus', kind: 'main', packageId: 'kBn5NKgoTy', port: 8132 }
    ];
    function postAt(port, path, body) {
        if (path === '/migration/prepare') {
            pendingByPort[port] = copy(body);
            return Promise.resolve({ ok: true, expiresInSeconds: 600 });
        }
        if (path === '/migration/peek') {
            return pendingByPort[port]
                ? Promise.resolve(copy(pendingByPort[port]))
                : Promise.reject(new Error('no-pending-transfer'));
        }
        if (path === '/migration/complete' || path === '/migration/discard') {
            pendingByPort[port] = null;
            return Promise.resolve({ ok: true });
        }
        return Promise.reject(new Error('route-not-found'));
    }
    return {
        pendingByPort,
        client() {
            return {
                discover: () => Promise.resolve(8130),
                discoverAll: role => Promise.resolve(role === 'arn0plus' ? sourcePorts : []),
                discoverLocal: () => Promise.resolve(8132),
                postLocal(role, path, body) { return postAt(8132, path, body); },
                postAt,
                post() { return Promise.reject(new Error('unused companion service hop')); }
            };
        }
    };
}

function createApp(options = {}) {
    const storage = options.storage || localStore();
    const menus = [];
    const toasts = [];
    const pending = [];
    const transfer = options.transfer || createTransferChannel();
    const wallpaper = {
        exportPinBlobs: () => options.exportPins ? options.exportPins() : Promise.resolve([]),
        replacePinBlobs: blobs => { wallpaper.imported = blobs; return Promise.resolve(); }
    };
    const window = {
        UI: {
            menu(title, rows) {
                menus.push(title);
                if (options.choose) options.choose(title, rows);
            },
            busy(promise) { pending.push(promise); return promise; },
            toast(message) { toasts.push(message); }
        },
        Wallpaper: wallpaper,
        Prefs: {
            save() {
                if (!storage.getItem('arn0.prefs.v1')) {
                    storage.setItem('arn0.prefs.v1', JSON.stringify({ wallpaper: { mode: 'live' } }));
                }
                return true;
            }
        },
        CompanionClient: transfer.client(options.role || 'arn0plus')
    };
    const context = vm.createContext({
        window,
        UI: window.UI,
        Wallpaper: window.Wallpaper,
        Prefs: window.Prefs,
        CompanionClient: window.CompanionClient,
        DevLog: { log() {} },
        localStorage: storage,
        Promise,
        Uint8Array,
        Blob,
        FileReader: class {},
        Date,
        JSON,
        Object,
        Array,
        String,
        Error,
        setTimeout(callback) { callback(); return 1; },
        clearTimeout() {},
        location: { reload() { window.reloaded = true; } }
    });
    vm.runInContext(source, context);
    return { window, storage, menus, toasts, pending, wallpaper, transfer };
}

test('export snapshots current preferences and places a one-time transfer in companion memory', async () => {
    const transfer = createTransferChannel();
    const app = createApp({ transfer, choose(title, rows) {
        if (title === 'Prepare Oda migration transfer?') rows[1].run();
    } });
    app.window.OdaMigration.exportForOda();
    assert.equal(app.pending.length, 1);
    await app.pending[0];
    assert.equal(transfer.pendingByPort[8132].format, 'arn0plus-settings');
    assert.equal(JSON.parse(transfer.pendingByPort[8132].local['arn0.prefs.v1']).wallpaper.mode, 'live');
    assert.equal(app.toasts.at(-1), 'Transfer prepared in Arn0+ companion memory. It expires in 10 minutes; import it into Oda now.');
});

test('Oda imports a companion transfer, restores settings, and acknowledges it', async () => {
    const transfer = createTransferChannel();
    transfer.pendingByPort[8132] = {
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-20T00:00:00.000Z',
        local: {
            'arn0.prefs.v1': JSON.stringify({ wallpaper: { mode: 'photo', photo: 'coast' } }),
            'arn0.subsonic.creds.v1': JSON.stringify({ user: 'tv', password: 'secret' })
        },
        pins: []
    };
    const app = createApp({ transfer, role: 'oda', choose(title, rows) {
        if (title === 'Import Arn0+ setup?') rows[1].run();
        if (title === 'Import unencrypted transfer?') rows[1].run();
    } });
    app.window.OdaMigration.importFromArn0();
    await app.pending[0];
    await app.pending[1];
    await Promise.resolve();
    assert.deepEqual(JSON.parse(app.storage.getItem('arn0.prefs.v1')), {
        wallpaper: { mode: 'photo', photo: 'coast' }
    });
    assert.equal(JSON.parse(app.storage.getItem('arn0.subsonic.creds.v1')).password, 'secret');
    assert.equal(transfer.pendingByPort[8132], null);
    assert.equal(app.window.reloaded, true);
});

test('Oda finds the Arn0+ test copy among multiple companion instances by pending transfer', async () => {
    const transfer = createTransferChannel();
    transfer.failOdaFetch = true;
    transfer.pendingByPort[8132] = {
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-20T00:00:00.000Z',
        local: { 'arn0.prefs.v1': JSON.stringify({ wallpaper: { mode: 'live' } }) },
        pins: []
    };
    const app = createApp({ transfer, role: 'oda', choose(title, rows) {
        if (title === 'Import Arn0+ setup?') rows[1].run();
    } });
    app.window.OdaMigration.importFromArn0();
    await app.pending[0];
    assert.ok(app.menus.includes('Import unencrypted transfer?'));
    assert.ok(transfer.pendingByPort[8132], 'handoff remains available until import is acknowledged');
    assert.equal(transfer.pendingByPort[8130], null, 'the unrelated primary instance stays untouched');
});

test('export includes a bounded reason when the TV rejects pin storage access', async () => {
    const app = createApp({
        exportPins: () => Promise.reject(new Error('IndexedDB access denied')),
        choose(title, rows) {
            if (title === 'Prepare Oda migration transfer?') rows[1].run();
        }
    });
    app.window.OdaMigration.exportForOda();
    await app.pending[0].catch(() => {});
    await Promise.resolve();
    assert.match(app.toasts.at(-1), /Migration failed \(IndexedDB access denied\)/);
});
