/*
 * Lab diagnostics, included in all builds: reports exposed APIs and tests shared Documents access.
 * The storage check creates, reads, and deletes one temporary marker file; power experiments live
 * separately in platform-probe-experimental.js (local only).
 *
 * It enumerates rather than assuming. Samsung's web API surface is split between the standard
 * `tizen.*` namespace and Samsung's own `webapis.*`, the documentation covers several firmware
 * generations at once, and forum answers about the Power API on TV contradict each other. Asking
 * the device is the only thing that settles it — the same reason the render probe exists.
 *
 * Deliberately no new privilege in config.xml. An unrecognised privilege can fail a package at
 * install time, and there is no point risking that before knowing whether the API is even there.
 *
 * Result on the reference Q70B (T-PTMDEUC-1720.7): there is no power API at all. `tizen` exposes
 * 57 namespaces and `power` is not one of them, and neither `webapis.power` nor
 * `webapis.appcommon` exists, so a web app cannot turn this panel off and no privilege would
 * change that. The screen saver fades to black instead, and the TV's own Eco Solution ▸ Auto
 * Power Off is the real power-off.
 *
 * Caveat: before 0.9.14 index.html did not load Samsung's webapis.js, so every "no webapis.*"
 * finding above may only mean the script was not loaded. Re-run it on a build that loads it.
 *
 * The same run shows what a missing privilege actually looks like, for contrast: `productinfo`
 * does exist and every one of its methods threw SecurityError. An absent API gives you nothing
 * to be refused by.
 */
(function () {
    'use strict';

    var log = DevLog.log;

    // Native bindings do not always enumerate, so known names are probed by hand as well.
    var TIZEN_NAMES = ['power', 'application', 'systeminfo', 'tvwindow', 'tvinputdevice',
        'tvaudiocontrol', 'tvdisplaycontrol', 'tvchannel', 'tvinfo', 'productinfo', 'filesystem',
        'preference', 'time', 'websetting'];

    var WEBAPIS_NAMES = ['appcommon', 'productinfo', 'network', 'avplay', 'avinfo', 'tvinfo',
        'adinfo', 'sso', 'recognition', 'tvwindow', 'power', 'display'];

    function keysOf(obj) {
        var out = [];
        try {
            Object.keys(obj).forEach(function (k) { out.push(k); });
        } catch (e) {
            // Host objects may refuse enumeration entirely.
        }
        return out;
    }

    // Reports what a namespace holds, by enumeration and by probing names it may not enumerate.
    function describe(label, obj, names) {
        if (!obj) {
            log('  ' + label + ': absent');
            return;
        }
        var enumerated = keysOf(obj);
        var probed = [];
        names.forEach(function (n) {
            if (typeof obj[n] !== 'undefined' && enumerated.indexOf(n) < 0) probed.push(n);
        });
        log('  ' + label + ': ' + (enumerated.length ? enumerated.sort().join(', ') : '(enumerates nothing)'));
        if (probed.length) log('    also present but not enumerable: ' + probed.sort().join(', '));
    }

    function describeMembers(label, obj) {
        if (!obj) {
            // Stated outright rather than left to be inferred from the namespace listing: whether
            // this exists is the question the probe is here to answer.
            log('  ' + label + ': absent');
            return;
        }
        var members = keysOf(obj);
        var fns = members.filter(function (k) {
            try {
                return typeof obj[k] === 'function';
            } catch (e) {
                return false;
            }
        });
        log('  ' + label + ' members: ' + (members.length ? members.sort().join(', ') : '(none enumerable)'));
        if (fns.length) log('    callable: ' + fns.sort().join(', '));
    }

    function errText(e) {
        if (!e) return 'no error';
        return (e.name || 'Error') + ': ' + (e.message || String(e));
    }

    // Read-only calls only; nothing here changes the state of the TV.
    function reportApis() {
        log('--- platform probe start ---');

        if (typeof window.tizen === 'undefined') {
            log('  window.tizen is absent (browser preview, or the TV denied the APIs)');
        } else {
            describe('tizen', window.tizen, TIZEN_NAMES);
            describeMembers('tizen.power', window.tizen.power);
            if (window.tizen.power && typeof window.tizen.power.isScreenOn === 'function') {
                try {
                    log('  tizen.power.isScreenOn() -> ' + window.tizen.power.isScreenOn());
                } catch (e) {
                    log('  tizen.power.isScreenOn() threw ' + errText(e));
                }
            }
        }

        describe('webapis', window.webapis, WEBAPIS_NAMES);
        if (window.webapis) {
            describeMembers('webapis.appcommon', window.webapis.appcommon);
            describeMembers('webapis.power', window.webapis.power);
        }

        /*
         * Answers the 4K question from the device rather than from Samsung's spec tables: the
         * panel can be UHD while the application surface stays 1920x1080, which is what the
         * render probe reported.
         */
        var info = (window.webapis && window.webapis.productinfo) ||
            (window.tizen && window.tizen.productinfo);
        if (info) {
            [['isUdPanelSupported', 'UHD panel'], ['is8KPanelSupported', '8K panel'],
                ['getRealModel', 'model'], ['getFirmware', 'firmware'],
                ['getSmartTVServerVersion', 'server version']].forEach(function (pair) {
                if (typeof info[pair[0]] !== 'function') return;
                try {
                    log('  productinfo.' + pair[0] + '() -> ' + info[pair[0]]() + '  (' + pair[1] + ')');
                } catch (e) {
                    log('  productinfo.' + pair[0] + '() threw ' + errText(e));
                }
            });
        } else {
            log('  productinfo: absent');
        }

        log('--- platform probe end ---');
    }

    function filesystemCall(stage, invoke) {
        return new Promise(function (resolve, reject) {
            var settled = false;
            var timer = setTimeout(function () {
                failed(new Error('timed out after 15 seconds'));
            }, 15000);
            function finish(callback, value) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                callback(value);
            }
            function failed(error) {
                finish(reject, new Error(stage + ': ' + errText(error)));
            }
            log('  ' + stage + ': starting');
            try {
                invoke(function (value) {
                    if (settled) return;
                    log('  ' + stage + ': ok');
                    finish(resolve, value);
                }, failed);
            } catch (error) {
                failed(error);
            }
        });
    }

    function probeFileLocation(location) {
        var name = 'oda-migration-probe-' + location.replace(/[^a-z0-9-]/gi, '-') + '-' + Date.now() + '.tmp';
        var marker = 'arn0-oda-storage-probe';
        var file = null;
        var parent = null;
        log('--- ' + location + ' read/write probe v2 (correct File API) start ---');
        UI.busyShow();
        var result = filesystemCall('resolve ' + location + ' (rw)', function (ok, fail) {
            if (!window.tizen || !tizen.filesystem || !tizen.filesystem.resolve) {
                fail(new Error('Tizen filesystem API unavailable'));
                return;
            }
            tizen.filesystem.resolve(location, ok, fail, 'rw');
        }).then(function (directory) {
            parent = directory;
            return filesystemCall('create temporary file (' + location + ')', function (ok) {
                file = directory.createFile(name);
                if (!file || !file.fullPath) throw new Error('createFile returned no File');
                ok(file);
            });
        }).then(function () {
            return filesystemCall('resolve created file (' + location + ')', function (ok) {
                var resolved = parent.resolve(name);
                if (!resolved || resolved.fullPath !== file.fullPath) throw new Error('resolved file mismatch');
                ok();
            });
        }).then(function () {
            return filesystemCall('write temporary file (' + location + ')', function (ok, fail) {
                file.openStream('w', function (stream) {
                    try {
                        stream.write(marker);
                        stream.close();
                        ok();
                    } catch (error) {
                        try { stream.close(); } catch (ignore) { /* closed */ }
                        fail(error);
                    }
                }, fail, 'UTF-8');
            });
        }).then(function () {
            return filesystemCall('read temporary file (' + location + ')', function (ok, fail) {
                file.readAsText(ok, fail, 'UTF-8');
            });
        }).then(function (text) {
            if (text !== marker) throw new Error('readback did not match');
            log('  readback: verified');
            return filesystemCall('delete temporary file (' + location + ')', function (ok, fail) {
                parent.deleteFile(file.fullPath, ok, fail);
            });
        }).then(function () {
            file = null;
            log(location + ' read/write probe: PASS; temporary file deleted');
            UI.toast(location + ' read/write works — see Lab log');
        }).catch(function (error) {
            log(location + ' read/write probe: FAILED ' + errText(error));
            if (!file) {
                UI.toast(location + ' test failed — see Lab log');
                return;
            }
            return filesystemCall('cleanup temporary file (' + location + ')', function (ok, fail) {
                parent.deleteFile(file.fullPath, ok, fail);
            }).catch(function (cleanupError) {
                log('  cleanup also failed: ' + errText(cleanupError));
            }).then(function () {
                UI.toast(location + ' test failed — see Lab log');
            });
        }).then(function () {
            UI.busyHide();
        });
        return result;
    }

    function probeApis() {
        UI.busyShow();
        try {
            reportApis();
            UI.toast('Platform probe done — see the log');
        } catch (error) {
            log('Platform probe could not finish: ' + errText(error));
            UI.toast('Platform probe incomplete — see the log');
        } finally {
            UI.busyHide();
        }
    }

    window.PlatformProbe = {
        actions: function () {
            return [
                { label: 'Platform probe: what APIs this TV exposes', run: probeApis },
                { label: 'Test shared Documents read/write', run: function () { return probeFileLocation('documents'); } },
                { label: 'Test shared Downloads read/write', run: function () { return probeFileLocation('downloads'); } },
                { label: 'Test private storage write (control)', run: function () { return probeFileLocation('wgt-private'); } },
                { label: 'Test private temp storage (control)', run: function () { return probeFileLocation('wgt-private-tmp'); } }
            ];
        }
    };
})();
