/* One-time, encrypted Arn0+ → Oda settings transfer through TV-shared Documents storage. */
(function () {
    'use strict';

    var FORMAT = 'oda-migration-encrypted';
    var PAYLOAD_FORMAT = 'arn0plus-settings';
    var VERSION = 1;
    var KDF_ITERATIONS = 120000;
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

    function fromUtf8(bytes) {
        if (window.TextDecoder) return new window.TextDecoder('utf-8').decode(bytes);
        var binary = '';
        for (var i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
        }
        return decodeURIComponent(escape(binary));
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

    function subtle() {
        if (!window.crypto || !window.crypto.subtle || !window.crypto.getRandomValues) {
            throw new Error('crypto-unavailable');
        }
        return window.crypto.subtle;
    }

    function deriveKey(passphrase, salt) {
        var api = subtle();
        return api.importKey('raw', utf8(passphrase), 'PBKDF2', false, ['deriveKey'])
            .then(function (material) {
                return api.deriveKey({
                    name: 'PBKDF2',
                    salt: salt,
                    iterations: KDF_ITERATIONS,
                    hash: 'SHA-256'
                }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            });
    }

    function encryptPayload(payload, passphrase) {
        var api = subtle();
        var salt = new Uint8Array(16);
        var iv = new Uint8Array(12);
        window.crypto.getRandomValues(salt);
        window.crypto.getRandomValues(iv);
        var clear = utf8(JSON.stringify(payload));
        if (clear.length > MAX_CLEAR_BYTES) return Promise.reject(new Error('backup-too-large'));
        return deriveKey(passphrase, salt).then(function (key) {
            return api.encrypt({ name: 'AES-GCM', iv: iv }, key, clear);
        }).then(function (ciphertext) {
            return {
                format: FORMAT,
                version: VERSION,
                kdf: 'PBKDF2-SHA-256',
                iterations: KDF_ITERATIONS,
                salt: toBase64(salt),
                iv: toBase64(iv),
                ciphertext: toBase64(new Uint8Array(ciphertext))
            };
        });
    }

    function decryptEnvelope(envelope, passphrase) {
        if (!envelope || envelope.format !== FORMAT || envelope.version !== VERSION ||
                envelope.kdf !== 'PBKDF2-SHA-256' || envelope.iterations !== KDF_ITERATIONS ||
                typeof envelope.salt !== 'string' || typeof envelope.iv !== 'string' ||
                typeof envelope.ciphertext !== 'string') {
            return Promise.reject(new Error('backup-format'));
        }
        var api = subtle();
        var salt;
        var iv;
        var ciphertext;
        try {
            salt = fromBase64(envelope.salt);
            iv = fromBase64(envelope.iv);
            ciphertext = fromBase64(envelope.ciphertext);
        } catch (e) {
            return Promise.reject(new Error('backup-format'));
        }
        if (salt.length !== 16 || iv.length !== 12 || ciphertext.length > MAX_CLEAR_BYTES + 32) {
            return Promise.reject(new Error('backup-format'));
        }
        return deriveKey(passphrase, salt).then(function (key) {
            return api.decrypt({ name: 'AES-GCM', iv: iv }, key, ciphertext);
        }, function () {
            throw new Error('backup-unlock-failed');
        }).then(function (clear) {
            try { return JSON.parse(fromUtf8(new Uint8Array(clear))); }
            catch (e) { throw new Error('backup-format'); }
        }, function () {
            throw new Error('backup-unlock-failed');
        });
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
            dir.resolve(name, resolve, function () {
                dir.createFile(name, resolve, function () { reject(fileError()); });
            });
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
        var local = {};
        CONFIG_KEYS.forEach(function (key) {
            var value = localStorage.getItem(key);
            if (value !== null) local[key] = value;
        });
        if (!local['arn0.prefs.v1']) return Promise.reject(new Error('no-settings'));
        if (!window.Wallpaper || !Wallpaper.exportPinBlobs) return Promise.reject(new Error('pins-unavailable'));
        return Wallpaper.exportPinBlobs().then(function (items) {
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
        var previousPinsPromise = Wallpaper.exportPinBlobs();
        return previousPinsPromise.then(function (previousPins) {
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
        if (code === 'crypto-unavailable') return 'This TV does not support encrypted migration backups.';
        if (code === 'backup-not-found') return 'No Oda migration file found in TV Documents.';
        if (code === 'shared-storage-unavailable') return 'TV-shared Documents is unavailable; keep Arn0+ installed and contact support.';
        if (code === 'backup-too-large') return 'Backup is too large. Remove some saved pins, then try again.';
        if (code === 'no-settings') return 'No saved Arn0+ settings were found.';
        if (code === 'backup-format') return 'This migration backup is invalid or unsupported.';
        if (code === 'backup-unlock-failed') return 'Could not unlock the backup. Check the passphrase and keep Arn0+ installed.';
        if (code === 'pins-unavailable') return 'Saved photos could not be read or restored.';
        return 'Migration failed. Keep Arn0+ installed and try again.';
    }

    function toastError(err) {
        if (window.UI && UI.toast) UI.toast(friendlyMessage(err));
    }

    function askPassphrase(title, callback) {
        if (!window.SettingsCore || typeof SettingsCore.rename !== 'function') {
            toastError(new Error('keyboard-unavailable'));
            return;
        }
        SettingsCore.rename('', callback, { title: title, password: true, maxLength: 64 });
    }

    function withBusy(promise, success) {
        return UI.busy(promise).then(function () {
            UI.toast(success);
            return true;
        }, function (err) {
            toastError(err);
            return false;
        });
    }

    function exportForOda() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Prepare Oda migration?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Create encrypted backup', kind: 'action', run: function () {
                    askPassphrase('Set a backup passphrase', function (passphrase) {
                        if (passphrase.length < 8) {
                            UI.toast('Use at least 8 characters for the passphrase');
                            return;
                        }
                        askPassphrase('Confirm backup passphrase', function (confirmation) {
                            if (confirmation !== passphrase) {
                                UI.toast('Passphrases did not match');
                                return;
                            }
                            withBusy(collectPayload().then(function (payload) {
                                return encryptPayload(payload, passphrase);
                            }).then(function (envelope) {
                                return writeDocument(JSON.stringify(envelope));
                            }), 'Encrypted Oda backup saved to TV Documents. Keep Arn0+ until Oda confirms import.');
                        });
                    });
                }
            }
        ], { detail: 'Includes your saved settings, provider credentials and pinned photos. You will need this passphrase in Oda.' });
    }

    function importFromArn0() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Import Arn0+ setup?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Find backup in Documents', kind: 'action', run: function () {
                    readDocument().then(function (text) {
                        if (text.length > MAX_FILE_CHARS) throw new Error('backup-too-large');
                        var envelope;
                        try { envelope = JSON.parse(text); } catch (e) { throw new Error('backup-format'); }
                        askPassphrase('Enter backup passphrase', function (passphrase) {
                            withBusy(decryptEnvelope(envelope, passphrase).then(function (payload) {
                                return applyPayload(payload);
                            }), 'Import complete. Restarting Oda; verify it before removing Arn0+.').then(function (ok) {
                                if (ok) setTimeout(function () { location.reload(); }, 1200);
                            });
                        });
                    }).catch(toastError);
                }
            }
        ], { detail: 'This replaces Oda settings with the Arn0+ backup. Keep Arn0+ installed until you verify everything.' });
    }

    window.OdaMigrationCrypto = {
        encrypt: encryptPayload,
        decrypt: decryptEnvelope,
        validate: validatePayload,
        configKeys: CONFIG_KEYS.slice()
    };
    function deleteBackup() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Delete Oda migration backup?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Delete backup', kind: 'danger', run: function () {
                    withBusy(removeDocument(), 'Encrypted migration backup deleted.');
                }
            }
        ], { detail: 'Only delete this after confirming Oda has imported your setup.' });
    }

    window.OdaMigration = {
        exportForOda: exportForOda,
        importFromArn0: importFromArn0,
        deleteBackup: deleteBackup
    };
})();
