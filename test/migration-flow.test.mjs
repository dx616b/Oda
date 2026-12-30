import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/oda-migration.js', import.meta.url), 'utf8');
const advancedSource = readFileSync(new URL('../src/js/settings-advanced.js', import.meta.url), 'utf8');

function localStore(seed = {}) {
    const values = { ...seed };
    return {
        values,
        getItem(key) { return Object.hasOwn(values, key) ? values[key] : null; },
        setItem(key, value) { values[key] = String(value); },
        removeItem(key) { delete values[key]; }
    };
}

function documentFs(files, calls) {
    function makeFile(name) {
        return {
            name,
            fullPath: '/opt/usr/home/owner/content/Documents/' + name,
            get fileSize() { return Buffer.byteLength(files.get(name) || '', 'utf8'); },
            openStream(mode, success, failure, encoding) {
                calls.push('openStream:' + mode + ':' + encoding);
                success({
                    write(text) { files.set(name, String(text)); },
                    close() {}
                });
            },
            readAsText(success, failure, encoding) {
                calls.push('readAsText:' + encoding);
                success(files.get(name));
            }
        };
    }
    const directory = {
        resolve(name) {
            calls.push('resolve:' + name);
            if (!files.has(name)) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
            return makeFile(name);
        },
        createFile(name) {
            calls.push('createFile:' + name);
            if (arguments.length !== 1) throw new Error('createFile takes only a relative path');
            if (files.has(name)) throw Object.assign(new Error('exists'), { name: 'IOError' });
            files.set(name, '');
            return makeFile(name);
        },
        deleteFile(path, success, failure) {
            calls.push('deleteFile:' + path);
            const name = path.split('/').pop();
            files.delete(name);
            success(path);
        }
    };
    return {
        resolve(location, success, failure, mode) {
            calls.push('filesystem.resolve:' + location + ':' + mode);
            assert.equal(location, 'documents');
            success(directory);
        }
    };
}

function createApp(options = {}) {
    const storage = options.storage || localStore();
    const files = options.files || new Map();
    const fsCalls = [];
    const menus = [];
    const toasts = [];
    const pending = [];
    const wallpaper = {
        exportPinBlobs: () => options.exportPins ? options.exportPins() : Promise.resolve([]),
        replacePinBlobs: blobs => { wallpaper.imported = blobs; return Promise.resolve(); }
    };
    const window = {
        tizen: { filesystem: documentFs(files, fsCalls) },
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
        Prefs: window.Prefs,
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
        Buffer,
        setTimeout(callback) { Promise.resolve().then(callback); return 1; },
        clearTimeout() {},
        location: { reload() { window.reloaded = true; } }
    });
    vm.runInContext(source, context);
    return { window, storage, files, fsCalls, menus, toasts, pending, wallpaper };
}

test('Oda Advanced offers import without a separate backup-delete row', () => {
    const context = vm.createContext({ window: { LAUNCHER_CONFIG: { devLogUrl: '' } } });
    vm.runInContext(advancedSource, context);
    const labels = context.window.SettingsAdvanced.entries().map(entry => entry.label);
    assert.ok(labels.includes('Import Arn0+ setup'));
    assert.equal(labels.includes('Delete Oda migration backup'), false);
});

test('export writes a valid backup using synchronous File create/resolve APIs', async () => {
    const app = createApp({ choose(title, rows) {
        if (title === 'Create Oda migration backup?') rows[1].run();
    } });
    app.window.OdaMigration.exportForOda();
    assert.equal(app.pending.length, 1);
    await app.pending[0];
    const saved = app.files.get('oda-migration.json');
    assert.ok(saved, 'backup was written to TV-shared Documents');
    const payload = JSON.parse(saved);
    assert.equal(payload.format, 'arn0plus-settings');
    assert.equal(JSON.parse(payload.local['arn0.prefs.v1']).wallpaper.mode, 'live');
    assert.ok(app.fsCalls.includes('createFile:oda-migration.json'));
    assert.ok(app.fsCalls.includes('resolve:oda-migration.json'));
    assert.ok(app.fsCalls.includes('openStream:w:UTF-8'));
    assert.equal(app.toasts.at(-1), 'Backup saved to TV Documents. It is unencrypted; keep it on this TV and import it into Oda now.');
});

test('export resolves and overwrites an existing backup without creating another file', async () => {
    const files = new Map([['oda-migration.json', 'old data']]);
    const app = createApp({ files, choose(title, rows) {
        if (title === 'Create Oda migration backup?') rows[1].run();
    } });
    app.window.OdaMigration.exportForOda();
    await app.pending[0];
    assert.equal(JSON.parse(files.get('oda-migration.json')).format, 'arn0plus-settings');
    assert.equal(app.fsCalls.includes('createFile:oda-migration.json'), false);
});

test('Oda imports settings and credentials, then deletes the backup via its parent directory', async () => {
    const files = new Map([['oda-migration.json', JSON.stringify({
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-21T00:00:00.000Z',
        local: {
            'arn0.prefs.v1': JSON.stringify({ wallpaper: { mode: 'photo', photo: 'coast' } }),
            'arn0.subsonic.creds.v1': JSON.stringify({ user: 'tv', password: 'secret' })
        },
        pins: []
    })]]);
    const app = createApp({ files, choose(title, rows) {
        if (title === 'Import Arn0+ setup?') rows[1].run();
        if (title === 'Import settings file?') rows[1].run();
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
    assert.ok(app.fsCalls.some(call => call === 'deleteFile:/opt/usr/home/owner/content/Documents/oda-migration.json'));
    assert.equal(app.window.reloaded, true);
});

test('export includes a bounded reason when pinned-photo storage rejects the read', async () => {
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
