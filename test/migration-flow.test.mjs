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

function documentFs(files, hangCreateFile = false) {
    function file(name) {
        return {
            get fileSize() { return (files.get(name) || '').length; },
            openStream(mode, success) {
                assert.equal(mode, 'w');
                success({ write(text) { files.set(name, text); }, close() {} });
            },
            readAsText(success) { success(files.get(name)); },
            deleteFile(success) { files.delete(name); success(); }
        };
    }
    const directory = {
        resolve(name, success, failure) {
            if (files.has(name)) success(file(name));
            else failure(new Error('not found'));
        },
        createFile(name, success) {
            files.set(name, '');
            if (!hangCreateFile) success(file(name));
        }
    };
    return {
        resolve(location, success) {
            assert.equal(location, 'documents');
            success(directory);
        }
    };
}

function createApp(options = {}) {
    const storage = options.storage || localStore();
    const files = options.files || new Map();
    const menus = [];
    const toasts = [];
    const pending = [];
    const wallpaper = {
        exportPinBlobs: () => options.exportPins ? options.exportPins() : Promise.resolve([]),
        replacePinBlobs: blobs => { wallpaper.imported = blobs; return Promise.resolve(); }
    };
    const window = {
        tizen: { filesystem: documentFs(files, options.hangCreateFile) },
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
        }
    };
    const context = vm.createContext({
        window,
        UI: window.UI,
        Wallpaper: window.Wallpaper,
        tizen: window.tizen,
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
        setTimeout(callback) { Promise.resolve().then(callback); return 1; },
        clearTimeout() {},
        location: { reload() { window.reloaded = true; } }
    });
    vm.runInContext(source, context);
    return { window, storage, files, menus, toasts, pending, wallpaper };
}

test('export writes a local migration backup even when preferences had not been saved yet', async () => {
    const app = createApp({ choose(title, rows) {
        if (title === 'Create Oda migration backup?') rows[1].run();
    } });
    app.window.OdaMigration.exportForOda();
    assert.equal(app.pending.length, 1);
    await app.pending[0];
    const saved = app.files.get('oda-migration.json');
    assert.ok(saved, 'backup was written to shared Documents');
    const payload = JSON.parse(saved);
    assert.equal(payload.format, 'arn0plus-settings');
    assert.equal(JSON.parse(payload.local['arn0.prefs.v1']).wallpaper.mode, 'live');
    assert.equal(app.toasts.at(-1), 'Backup saved to TV Documents. It is unencrypted; keep it on this TV and import it into Oda now.');
});

test('export recovers a created file when Tizen never calls createFile success', async () => {
    const app = createApp({
        hangCreateFile: true,
        choose(title, rows) {
            if (title === 'Create Oda migration backup?') rows[1].run();
        }
    });
    app.window.OdaMigration.exportForOda();
    await app.pending[0];
    await Promise.resolve();
    const saved = app.files.get('oda-migration.json');
    assert.ok(saved, 'file was resolved after the create callback failed to arrive');
    assert.equal(JSON.parse(saved).format, 'arn0plus-settings');
    assert.equal(app.toasts.at(-1), 'Backup saved to TV Documents. It is unencrypted; keep it on this TV and import it into Oda now.');
});

test('export includes a bounded reason when the TV rejects pin storage access', async () => {
    const app = createApp({
        exportPins: () => Promise.reject(new Error('IndexedDB access denied')),
        choose(title, rows) {
            if (title === 'Create Oda migration backup?') rows[1].run();
        }
    });
    app.window.OdaMigration.exportForOda();
    await app.pending[0].catch(() => {});
    await Promise.resolve();
    assert.match(app.toasts.at(-1), /Migration failed \(IndexedDB access denied\)/);
});

test('Oda imports the backup, restores settings, and deletes the temporary file', async () => {
    const files = new Map([['oda-migration.json', JSON.stringify({
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-20T00:00:00.000Z',
        local: {
            'arn0.prefs.v1': JSON.stringify({ wallpaper: { mode: 'photo', photo: 'coast' } }),
            'arn0.subsonic.creds.v1': JSON.stringify({ user: 'tv', password: 'secret' })
        },
        pins: []
    })]]);
    const app = createApp({ files, choose(title, rows) {
        if (title === 'Import Arn0+ setup?') rows[1].run();
        if (title === 'Import unencrypted backup?') rows[1].run();
    } });
    app.window.OdaMigration.importFromArn0();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.pending.length, 1);
    await app.pending[0];
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(JSON.parse(app.storage.getItem('arn0.prefs.v1')), {
        wallpaper: { mode: 'photo', photo: 'coast' }
    });
    assert.equal(JSON.parse(app.storage.getItem('arn0.subsonic.creds.v1')).password, 'secret');
    assert.equal(files.has('oda-migration.json'), false);
    assert.equal(app.window.reloaded, true);
});
