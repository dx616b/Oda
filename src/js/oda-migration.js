/* One-time, same-TV Arn0+ → Oda settings transfer through dynamic companion channels. */
(function () {
    'use strict';

    var PAYLOAD_FORMAT = 'arn0plus-settings';
    var VERSION = 1;
    var MAX_CLEAR_BYTES = 48 * 1024 * 1024;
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
        if (code === 'no-pending-transfer') return 'No pending Arn0+ transfer was found. Prepare it in Arn0+ and retry.';
        if (code === 'source-companion-unreachable' || code === 'arn0plus-companion-not-found' || code === 'companion-not-found') {
            return 'Could not find Arn0+ companion on this TV. Keep Arn0+ installed, prepare the transfer, and retry.';
        }
        if (code === 'body-too-large' || code === 'backup-too-large') return 'Transfer is too large. Remove some saved pins, then try again.';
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
        UI.menu('Prepare Oda migration transfer?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Prepare one-time transfer', kind: 'danger', run: function () {
                    withBusy(collectPayload().then(function (payload) {
                        if (!window.CompanionClient) throw new Error('companion-not-found');
                        return window.CompanionClient.postLocal('arn0plus', '/migration/prepare', payload, 120000);
                    }), 'Transfer prepared in Arn0+ companion memory. It expires in 10 minutes; import it into Oda now.');
                }
            }
        ], { detail: 'Passwords, API keys and pinned photos are sent unencrypted over localhost and held in companion memory for up to 10 minutes. No file is written; other local apps may access the active transfer.' });
    }

    function fetchTransfer() {
        if (!window.CompanionClient) return Promise.reject(new Error('companion-not-found'));
        return window.CompanionClient.discoverAll('arn0plus').then(function (sources) {
            function trySource(index, lastError) {
                if (index >= sources.length) return Promise.reject(lastError || new Error('no-pending-transfer'));
                var source = sources[index];
                return window.CompanionClient.postAt(source.port, '/migration/peek', {}, 120000).then(function (payload) {
                    try {
                        validatePayload(payload);
                    } catch (e) {
                        return trySource(index + 1, new Error('backup-format'));
                    }
                    return { payload: payload, sourcePort: source.port, sourcePackageId: source.packageId };
                }, function (error) {
                    if (error && error.message === 'no-pending-transfer') return trySource(index + 1, error);
                    if (error && error.status === 404) return trySource(index + 1, error);
                    if (error && (error.message === 'companion-network-error' || error.message === 'companion-timeout')) {
                        return trySource(index + 1, error);
                    }
                    throw error;
                });
            }
            return trySource(0, null);
        });
    }

    function transferAction(action, sourcePort) {
        return window.CompanionClient.postAt(sourcePort, '/migration/' + action, {}, 30000);
    }

    function discardPendingTransfer() {
        return window.CompanionClient.discoverAll('arn0plus').then(function (sources) {
            function trySource(index, lastError) {
                if (index >= sources.length) return Promise.reject(lastError || new Error('no-pending-transfer'));
                var source = sources[index];
                return window.CompanionClient.postAt(source.port, '/migration/peek', {}, 30000).then(function () {
                    return transferAction('discard', source.port);
                }).catch(function (error) {
                    if (error && (error.message === 'no-pending-transfer' || error.status === 404)) {
                        return trySource(index + 1, error);
                    }
                    throw error;
                });
            }
            return trySource(0, null);
        });
    }

    function importFromArn0() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Import Arn0+ setup?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Fetch transfer from Arn0+ companion', kind: 'action', run: function () {
                    UI.busy(fetchTransfer()).then(function (transfer) {
                        var payload = transfer.payload;
                        UI.menu('Import unencrypted transfer?', [
                            { label: 'Cancel', kind: 'action', current: true },
                            {
                                label: 'Import settings', kind: 'danger', run: function () {
                                    withBusy(applyPayload(payload).then(function () {
                                        return transferAction('complete', transfer.sourcePort).then(function () { return true; }, function () { return false; });
                                    }), function (completed) {
                                        return completed
                                            ? 'Imported and cleared the one-time transfer. Restarting Oda; verify it before removing Arn0+.'
                                            : 'Imported, but could not clear the pending transfer. Restart Oda and verify it; Arn0+ remains installed.';
                                    }).then(function (ok) {
                                        if (ok) setTimeout(function () { location.reload(); }, 1200);
                                    });
                                }
                            }
                        ], { detail: 'This transfer contains credentials and is unencrypted in memory on this TV. It is cleared after successful import.' });
                    }, toastError);
                }
            }
        ], { detail: 'Prepare the one-time transfer in Arn0+ first. Both companion services must be running on this TV.' });
    }

    function deleteBackup() {
        if (!window.UI || !UI.menu) return;
        UI.menu('Discard pending Arn0+ transfer?', [
            { label: 'Cancel', kind: 'action', current: true },
            {
                label: 'Discard transfer', kind: 'danger', run: function () {
                    if (!window.CompanionClient) {
                        toastError(new Error('companion-not-found'));
                        return;
                    }
                    withBusy(discardPendingTransfer(), 'Pending Arn0+ transfer discarded from companion memory.');
                }
            }
        ], { detail: 'Removes the one-time transfer from the Arn0+ companion without touching either app’s settings.' });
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
