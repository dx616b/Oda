/* One-time, same-TV Arn0+ → Oda settings transfer through shared Documents storage. */
(function () {
    'use strict';

    var PAYLOAD_FORMAT = 'arn0plus-settings';
    var VERSION = 1;
    var FILE_NAME = 'oda-migration.json';
    var MAX_CLEAR_BYTES = 48 * 1024 * 1024;
    var MAX_FILE_CHARS = 68 * 1024 * 1024;
    var CONFIG_KEYS = [
        'arn0.prefs.v1',
        'arn0.wallpaper',
        'arn0.subsonic.creds.v1',
        'arn0.immich.v1',
        'arn0.unsplash.v1',
        'arn0.wallhaven.v1'
    ];
    var TRANSIENT_KEYS = [
        'arn0.apps.v1',
        'arn0.liveWallpaper.v11',
        'arn0.radio-browser.v1',
        'arn0.somafm.v1',
        'arn0.weather.v5',
        'arn0.radio.failures.v1'
    ];
    var allowedKeys = Object.create(null);
    CONFIG_KEYS.forEach(function (key) { allowedKeys[key] = true; });

    function utf8(text) {
        if (window.TextEncoder) return new window.TextEncoder().encode(text);
        var binary = unescape(encodeURIComponent(text));
        var result = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
        return result;
    }

    function toBase64(bytes) {
        var binary = '';
        for (var i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
        }
        return window.btoa(binary);
    }

    function fromBase64(value) {
        var binary = window.atob(value);
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    }

    function ensurePrefsSaved(storage, prefs) {
        if (!storage || !prefs || typeof prefs.save !== 'function' || prefs.save() === false) {
            throw new Error('settings-save-failed');
        }
        var snapshot = storage.getItem('arn0.prefs.v1');
        if (typeof snapshot !== 'string') throw new Error('settings-save-failed');
        return snapshot;
    }

    function validatePayload(payload) {
        if (!payload || payload.format !== PAYLOAD_FORMAT || payload.version !== VERSION ||
                !payload.local || typeof payload.local !== 'object' || Array.isArray(payload.local) ||
                !Array.isArray(payload.pins) || payload.pins.length > 20) {
            throw new Error('backup-format');
        }
        if (typeof payload.local['arn0.prefs.v1'] !== 'string') throw new Error('backup-format');
        try { JSON.parse(payload.local['arn0.prefs.v1']); } catch (e) { throw new Error('backup-format'); }
        Object.keys(payload.local).forEach(function (key) {
            if (!allowedKeys[key] || typeof payload.local[key] !== 'string') throw new Error('backup-format');
        });
        var seen = Object.create(null);
        var pinBytes = 0;
        payload.pins.forEach(function (pin) {
            if (!pin || typeof pin.key !== 'string' || !pin.key || seen[pin.key] ||
                    typeof pin.type !== 'string' || typeof pin.data !== 'string') throw new Error('backup-format');
            seen[pin.key] = true;
            pinBytes += pin.data.length;
            if (pinBytes > MAX_CLEAR_BYTES) throw new Error('backup-too-large');
        });
        return payload;
    }

    function fileError() {
        return new Error('shared-storage-unavailable');
    }

    function documents(mode) {
        return new Promise(function (resolve, reject) {
            if (!window.tizen || !tizen.filesystem || !tizen.filesystem.resolve) {
                reject(fileError());
                return;
            }
            try {
                tizen.filesystem.resolve('documents', resolve, function () { reject(fileError()); }, mode);
            } catch (e) {
                reject(fileError());
            }
        });
    }

    function resolveOrCreate(dir, name) {
        return new Promise(function (resolve, reject) {
            var settled = false;
            var verificationStarted = false;
            var timer = null;
            function finish(callback, value) {
                if (settled) return;
                settled = true;
                if (timer !== null) clearTimeout(timer);
                callback(value);
            }
            function found(file) { finish(resolve, file); }
            function failed(error) { finish(reject, error || fileError()); }
            function verifyCreatedFile() {
                if (settled || verificationStarted) return;
                verificationStarted = true;
                if (timer !== null) clearTimeout(timer);
                timer = setTimeout(function () {
                    failed(new Error('shared-storage-create-failed'));
                }, 5000);
                try {
                    dir.resolve(name, found, failed);
                } catch (e) {
                    failed(e);
                }
            }
            function createFile() {
                try {
                    dir.createFile(name, found, verifyCreatedFile);
                } catch (e) {
                    verifyCreatedFile();
                }
                if (!settled && !verificationStarted) {
                    timer = setTimeout(verifyCreatedFile, 5000);
                }
            }
            try {
                dir.resolve(name, found, createFile);
            } catch (e) {
                createFile();
            }
        });
    }

    function writeDocument(text) {
        if (text.length > MAX_FILE_CHARS) return Promise.reject(new Error('backup-too-large'));
        return documents('rw').then(function (dir) {
            return resolveOrCreate(dir, FILE_NAME).then(function (file) {
                return new Promise(function (resolve, reject) {
                    file.openStream('w', function (stream) {
                        try {
                            stream.write(text);
                            stream.close();
                            resolve();
                        } catch (e) {
                            try { stream.close(); } catch (ignore) { /* closed */ }
                            reject(fileError());
                        }
                    }, function () { reject(fileError()); }, 'UTF-8');
                });
            });
        });
    }

    function readDocument() {
        return documents('r').then(function (dir) {
            return new Promise(function (resolve, reject) {
                dir.resolve(FILE_NAME, function (file) {
                    if (Number(file.fileSize) > MAX_FILE_CHARS) {
                        reject(new Error('backup-too-large'));
                        return;
                    }
                    file.readAsText(resolve, function () { reject(fileError()); }, 'UTF-8');
                }, function () { reject(new Error('backup-not-found')); });
            });
        });
    }

    function removeDocument() {
        return documents('rw').then(function (dir) {
            return new Promise(function (resolve, reject) {
                dir.resolve(FILE_NAME, function (file) {
                    file.deleteFile(resolve, function () { reject(fileError()); });
                }, function () { reject(new Error('backup-not-found')); });
            });
        });
    }

    function blobToRecord(item) {
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () {
                var bytes = new Uint8Array(reader.result);
                resolve({ key: item.key, type: item.type || 'application/octet-stream', data: toBase64(bytes) });
            };
            reader.onerror = function () { reject(new Error('pin-read-failed')); };
            reader.readAsArrayBuffer(item.blob);
        });
    }

    function collectPayload() {
        try {
            ensurePrefsSaved(localStorage, window.Prefs);
        } catch (e) {
            return Promise.reject(e);
        }
        var local = {};
        CONFIG_KEYS.forEach(function (key) {
            var value = localStorage.getItem(key);
            if (value !== null) local[key] = value;
        });
        if (!local['arn0.prefs.v1']) return Promise.reject(new Error('no-settings'));
        if (!window.Wallpaper || !Wallpaper.exportPinBlobs) return Promise.reject(new Error('pins-unavailable'));
        return Promise.resolve().then(function () {
            return Wallpaper.exportPinBlobs();
        }).then(function (items) {
            return Promise.all(items.map(blobToRecord));
        }).then(function (pins) {
            var payload = {
                format: PAYLOAD_FORMAT,
                version: VERSION,
                createdAt: new Date().toISOString(),
                local: local,
                pins: pins
            };
            validatePayload(payload);
            if (utf8(JSON.stringify(payload)).length > MAX_CLEAR_BYTES) throw new Error('backup-too-large');
            return payload;
        });
    }

    function restoreLocalStorage(local) {
        CONFIG_KEYS.forEach(function (key) {
            if (Object.prototype.hasOwnProperty.call(local, key)) localStorage.setItem(key, local[key]);
            else localStorage.removeItem(key);
        });
        TRANSIENT_KEYS.forEach(function (key) { localStorage.removeItem(key); });
    }

    function applyPayload(payload) {
        validatePayload(payload);
        if (!window.Wallpaper || !Wallpaper.replacePinBlobs) return Promise.reject(new Error('pins-unavailable'));
        var pinBlobs;
        try {
            pinBlobs = payload.pins.map(function (pin) {
                return { key: pin.key, blob: new Blob([fromBase64(pin.data)], { type: pin.type }) };
            });
        } catch (e) {
            return Promise.reject(new Error('backup-format'));
        }
        return Promise.resolve().then(function () {
            return Wallpaper.exportPinBlobs();
        }).then(function (previousPins) {
            var previousLocal = {};
            CONFIG_KEYS.forEach(function (key) { previousLocal[key] = localStorage.getItem(key); });
            return Wallpaper.replacePinBlobs(pinBlobs).then(function () {
                try {
                    restoreLocalStorage(payload.local);
                } catch (e) {
                    CONFIG_KEYS.forEach(function (key) {
                        try {
                            if (previousLocal[key] === null) localStorage.removeItem(key);
                            else localStorage.setItem(key, previousLocal[key]);
                        } catch (ignore) { /* best-effort rollback */ }
                    });
                    return Wallpaper.replacePinBlobs(previousPins).then(function () {
                        throw new Error('import-failed');
                    }, function () { throw new Error('import-failed'); });
                }
            });
        });
    }

    function friendlyMessage(err) {
        var code = err && err.message;
        if (code === 'backup-not-found') return 'No Oda migration file found in TV Documents.';
        if (code === 'shared-storage-unavailable') return 'TV-shared Documents is unavailable; keep Arn0+ installed and contact support.';
        if (code === 'shared-storage-create-failed') return 'The TV created no migration file in shared Documents; keep Arn0+ installed and contact support.';
        if (code === 'backup-too-large') return 'Backup is too large. Remove some saved pins, then try again.';
        if (code === 'no-settings') return 'No saved Arn0+ settings were found.';
        if (code === 'settings-save-failed') return 'Arn0+ could not save its current settings. Keep the app installed and retry.';
        if (code === 'backup-format') return 'This migration backup is invalid or unsupported.';
        if (code === 'pins-unavailable') return 'Saved photos could not be read or restored.';
        var detail = code ? String(code).replace(/[\r\n]+/g, ' ').slice(0, 80) : '';
        return 'Migration failed' + (detail ? ' (' + detail + ')' : '') + '. Keep Arn0+ installed and try again.';
    }

    function toastError(err) {
        if (window.UI && UI.toast) UI.toast(friendlyMessage(err));
    }

    function withBusy(promise, success) {
        return UI.busy(promise).then(function (value) {
            UI.toast(typeof success === 'function' ? success(value) : success);
            return true;
        }, function (err) {
            toastError(err);
            return false;
        });
    }

    function exportForOda() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Create Oda migration backup?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Create unencrypted backup', kind: 'danger', run: function () {
                    withBusy(collectPayload().then(function (payload) {
                        return writeDocument(JSON.stringify(payload));
                    }), 'Backup saved to TV Documents. It is unencrypted; keep it on this TV and import it into Oda now.');
                }
            }
        ], { detail: 'This temporary file includes saved passwords, API keys and pinned photos in plain text. Apps with shared-storage access may read it.' });
    }

    function importFromArn0() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Import Arn0+ setup?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Find backup in Documents', kind: 'action', run: function () {
                    readDocument().then(function (text) {
                        if (text.length > MAX_FILE_CHARS) throw new Error('backup-too-large');
                        var payload;
                        try { payload = validatePayload(JSON.parse(text)); } catch (e) { throw new Error('backup-format'); }
                        UI.menu('Import unencrypted backup?', [
                            { label: 'Cancel', kind: 'action', current: true },
                            {
                                label: 'Import settings', kind: 'danger', run: function () {
                                    withBusy(applyPayload(payload).then(function () {
                                        return removeDocument().then(function () { return true; }, function () { return false; });
                                    }), function (deleted) {
                                        return deleted
                                            ? 'Imported and removed the temporary backup. Restarting Oda; verify it before removing Arn0+.'
                                            : 'Imported, but could not delete the backup. Remove it manually after verifying Oda.';
                                    }).then(function (ok) {
                                        if (ok) setTimeout(function () { location.reload(); }, 1200);
                                    });
                                }
                            }
                        ], { detail: 'This file contains saved credentials. Import is local to this TV; it is deleted after a successful import.' });
                    }).catch(toastError);
                }
            }
        ], { detail: 'Choose this after Arn0+ has created the temporary Oda migration file.' });
    }

    function deleteBackup() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Delete Oda migration backup?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Delete backup', kind: 'danger', run: function () {
                    withBusy(removeDocument(), 'Migration backup deleted.');
                }
            }
        ], { detail: 'Only delete this after confirming Oda has imported your setup.' });
    }

    window.OdaMigrationFormat = {
        validate: validatePayload,
        ensurePrefsSaved: ensurePrefsSaved,
        configKeys: CONFIG_KEYS.slice()
    };
    window.OdaMigration = {
        exportForOda: exportForOda,
        importFromArn0: importFromArn0,
        deleteBackup: deleteBackup
    };
})();
