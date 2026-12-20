/* Local-build-only, read-only diagnostics for signals that may reveal a TV panel wake. */
(function () {
    'use strict';

    var MAX_MS = 30 * 60 * 1000;
    var SAMPLE_MS = 3000;
    var active = false;
    var startedAt = 0;
    var interval = null;
    var deadline = null;
    var listeners = [];
    var apiInFlight = {};
    var lastValues = {};
    var eventCount = 0;
    var sampleCount = 0;
    var errorLogged = {};
    var photoResumeTest = false;
    var photoHoldLogged = false;
    var photoResumeDeadline = null;
    var photoResumePending = false;

    function elapsed() { return Date.now() - startedAt; }

    function log(name, data) {
        var entry = data || {};
        entry.elapsedMs = elapsed();
        DevLog.log('Wake diagnostics: ' + name, entry);
    }

    function addListener(target, type, callback, capture) {
        if (!target || typeof target.addEventListener !== 'function') return false;
        try {
            target.addEventListener(type, callback, !!capture);
            listeners.push({ target: target, type: type, callback: callback, capture: !!capture });
            return true;
        } catch (e) {
            log('listener unavailable', { type: type, error: DevLog.errorText(e) });
            return false;
        }
    }

    function safeValue(value) {
        if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
        if (!value || typeof value !== 'object') return String(value);
        var fields = ['brightness', 'screenBrightness', 'currentBrightness', 'screenWidth', 'screenHeight',
            'resolutionWidth', 'resolutionHeight', 'dpi', 'dotsPerInch', 'rotation', 'orientationStatus',
            'state', 'screenState', 'isScreenOn'];
        var out = {};
        fields.forEach(function (key) {
            try {
                var v = value[key];
                if (v !== undefined && (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) out[key] = v;
            } catch (e) { /* opaque host property */ }
        });
        if (!Object.keys(out).length) {
            try { out.keys = Object.keys(value).slice(0, 24); }
            catch (e) { out.keys = '(not enumerable)'; }
        }
        return out;
    }

    function logWhenChanged(key, value, name) {
        var serialized;
        try { serialized = JSON.stringify(value); } catch (e) { serialized = String(value); }
        if (lastValues[key] === serialized) return;
        lastValues[key] = serialized;
        log(name + ' changed', { source: key, value: value });
    }

    function sampleDisplayProperty() {
        var sys = window.tizen && tizen.systeminfo;
        if (!sys || typeof sys.getPropertyValue !== 'function') {
            if (!errorLogged.displayApi) {
                errorLogged.displayApi = true;
                log('DISPLAY property unavailable', { api: 'tizen.systeminfo.getPropertyValue' });
            }
            return;
        }
        try {
            sys.getPropertyValue('DISPLAY', function (value) {
                sampleCount++;
                logWhenChanged('tizen.systeminfo.DISPLAY', safeValue(value), 'DISPLAY');
            }, function (error) {
                if (!errorLogged.displayRead) {
                    errorLogged.displayRead = true;
                    log('DISPLAY read failed', { error: DevLog.errorText(error) });
                }
            });
        } catch (error) {
            if (!errorLogged.displayThrow) {
                errorLogged.displayThrow = true;
                log('DISPLAY read threw', { error: DevLog.errorText(error) });
            }
        }
    }

    function callGetter(owner, namespace, method) {
        if (!owner) return;
        var fn;
        try { fn = owner[method]; } catch (e) { return; }
        if (typeof fn !== 'function') return;
        var key = namespace + '.' + method;
        if (apiInFlight[key]) return;
        apiInFlight[key] = true;
        var settled = false;
        var timer = setTimeout(function () {
            finish({ error: 'getter-timeout' });
        }, 1200);
        function finish(value) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            apiInFlight[key] = false;
            logWhenChanged(key, safeValue(value), 'API value');
        }
        function fail(error) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            apiInFlight[key] = false;
            if (!errorLogged[key]) {
                errorLogged[key] = true;
                log('API getter failed', { source: key, error: DevLog.errorText(error) });
            }
        }
        try {
            if (fn.length === 0) {
                var result = fn.call(owner);
                if (result !== undefined) finish(result);
                else fail('no synchronous result');
            } else fn.call(owner, finish, fail);
        } catch (error) { fail(error); }
    }

    function apiInventory() {
        var tizen = window.tizen;
        var webapis = window.webapis;
        var candidates = [
            ['tizen.power', tizen && tizen.power],
            ['tizen.systeminfo', tizen && tizen.systeminfo],
            ['tizen.tvdisplaycontrol', tizen && tizen.tvdisplaycontrol],
            ['webapis.power', webapis && webapis.power],
            ['webapis.tvdisplaycontrol', webapis && webapis.tvdisplaycontrol],
            ['webapis.display', webapis && webapis.display]
        ];
        var known = ['isScreenOn', 'getScreenState', 'getScreenBrightness', 'getBrightness',
            'getCurrentBrightness', 'setScreenBrightness', 'setBrightness', 'getPropertyValue',
            'addPropertyValueChangeListener', 'removePropertyValueChangeListener'];
        candidates.forEach(function (item) {
            var methods = [];
            if (item[1]) {
                var enumerated = [];
                try { enumerated = Object.keys(item[1]); } catch (e) { /* opaque host object */ }
                known.forEach(function (name) {
                    try { if (typeof item[1][name] === 'function' && enumerated.indexOf(name) < 0) enumerated.push(name); }
                    catch (e) { /* opaque host member */ }
                });
                methods = enumerated.filter(function (name) {
                    try { return typeof item[1][name] === 'function'; } catch (e) { return false; }
                }).sort().slice(0, 60);
            }
            log('API inventory', { api: item[0], present: !!item[1], methods: methods });
        });
    }

    function sampleKnownGetters() {
        var tizen = window.tizen;
        var webapis = window.webapis;
        [
            [tizen && tizen.power, 'tizen.power', ['isScreenOn', 'getScreenState']],
            [tizen && tizen.tvdisplaycontrol, 'tizen.tvdisplaycontrol', ['getScreenBrightness', 'getBrightness', 'getScreenState']],
            [webapis && webapis.power, 'webapis.power', ['isScreenOn', 'getScreenState']],
            [webapis && webapis.tvdisplaycontrol, 'webapis.tvdisplaycontrol', ['getScreenBrightness', 'getBrightness', 'getScreenState']],
            [webapis && webapis.display, 'webapis.display', ['getScreenBrightness', 'getBrightness', 'getScreenState']]
        ].forEach(function (group) {
            group[2].forEach(function (name) { callGetter(group[0], group[1], name); });
        });
    }

    function listenDisplayChanges() {
        var sys = window.tizen && tizen.systeminfo;
        if (!sys || typeof sys.addPropertyValueChangeListener !== 'function') return;
        try {
            var id = sys.addPropertyValueChangeListener('DISPLAY', function (value) {
                logWhenChanged('tizen.systeminfo.DISPLAY:event', safeValue(value), 'DISPLAY event');
            });
            if (id !== undefined && typeof sys.removePropertyValueChangeListener === 'function') {
                listeners.push({ remove: function () { sys.removePropertyValueChangeListener(id); } });
            }
            log('DISPLAY change listener registered', { listenerId: id === undefined ? null : id });
        } catch (error) {
            log('DISPLAY change listener unavailable', { error: DevLog.errorText(error) });
        }
    }

    function finishPhotoResumeTest(reason) {
        if (!photoResumeTest) return;
        photoResumeTest = false;
        photoHoldLogged = false;
        photoResumePending = false;
        if (photoResumeDeadline !== null) clearTimeout(photoResumeDeadline);
        photoResumeDeadline = null;
        log('key-resume photo test ended', { reason: reason || 'manual' });
    }

    function togglePhotoResumeTest() {
        if (photoResumeTest) { finishPhotoResumeTest('manual-stop'); return; }
        if (!active) start();
        photoResumeTest = true;
        photoHoldLogged = false;
        photoResumePending = false;
        log('key-resume photo test armed', { instruction: 'when Picture Off is confirmed, photos pause until a remote key reaches the screensaver' });
        photoResumeDeadline = setTimeout(function () { finishPhotoResumeTest('time-limit'); }, MAX_MS);
        UI.toast('Key-resume photo test armed — use the remote after Picture Off');
    }

    function pausePhotosWhileOff(screenIsOff) {
        if (!photoResumeTest || !screenIsOff) return false;
        if (!photoHoldLogged) {
            photoHoldLogged = true;
            log('photo rotation held while screenIsOff; waiting for a key');
        }
        return true;
    }

    function onScreenOffKey(key) {
        if (!photoResumeTest) return false;
        finishPhotoResumeTest('remote-key-received');
        photoResumePending = true;
        log('screen-off key received; allowing an immediate photo advance', { key: key });
        return true;
    }

    function photoAdvanceRequested() {
        if (!photoResumePending) return;
        photoResumePending = false;
        log('photo advance requested after screen-off key');
    }

    function stop(reason) {
        if (!active) return;
        finishPhotoResumeTest('diagnostics-stopped');
        active = false;
        if (interval !== null) clearInterval(interval);
        if (deadline !== null) clearTimeout(deadline);
        interval = null;
        deadline = null;
        listeners.forEach(function (entry) {
            try {
                if (entry.remove) entry.remove();
                else entry.target.removeEventListener(entry.type, entry.callback, entry.capture);
            } catch (e) { /* best-effort cleanup */ }
        });
        listeners = [];
        log('stopped', { reason: reason || 'manual', events: eventCount, displaySamples: sampleCount });
    }

    function start() {
        if (active) { stop('manual'); return; }
        active = true;
        startedAt = Date.now();
        eventCount = 0;
        sampleCount = 0;
        lastValues = {};
        errorLogged = {};
        DevLog.log('Wake diagnostics: armed for up to 30 minutes; read-only, no setters called', {
            visibility: document.visibilityState || 'unknown', hidden: !!document.hidden,
            focused: document.hasFocus ? document.hasFocus() : 'unknown'
        });

        function keyEvent(phase, event) {
            eventCount++;
            log('key ' + phase, {
                key: event && event.key || null,
                code: event && event.code || null,
                keyCode: event && (event.keyCode || event.which) || null,
                repeat: !!(event && event.repeat),
                visibility: document.visibilityState || 'unknown',
                hidden: !!document.hidden
            });
        }
        addListener(document, 'keydown', function (event) { keyEvent('down', event); }, true);
        addListener(document, 'keyup', function (event) { keyEvent('up', event); }, true);
        addListener(document, 'visibilitychange', function () {
            eventCount++;
            log('visibilitychange', { visibility: document.visibilityState || 'unknown', hidden: !!document.hidden });
        }, true);
        ['focus', 'blur', 'pageshow', 'pagehide'].forEach(function (type) {
            addListener(window, type, function () {
                eventCount++;
                log('window ' + type, { visibility: document.visibilityState || 'unknown', hidden: !!document.hidden });
            }, true);
        });
        apiInventory();
        listenDisplayChanges();
        sampleDisplayProperty();
        sampleKnownGetters();
        if (window.ScreenOff && ScreenOff.probeDisplayState) ScreenOff.probeDisplayState();
        interval = setInterval(function () {
            if (!active) return;
            sampleDisplayProperty();
            sampleKnownGetters();
        }, SAMPLE_MS);
        deadline = setTimeout(function () { stop('five-minute-limit'); }, MAX_MS);
        UI.toast('Wake diagnostics armed — see Lab log');
    }

    window.WakeDiagnostics = {
        actions: function () {
            return [
                { label: 'Start/stop wake + display diagnostics (30 min)', run: start },
                { label: 'Arm/disarm key-resume photo test (30 min)', run: togglePhotoResumeTest }
            ];
        },
        pausePhotosWhileOff: pausePhotosWhileOff,
        onScreenOffKey: onScreenOffKey,
        photoAdvanceRequested: photoAdvanceRequested,
        stop: stop
    };
})();
