/* Runtime discovery and HTTP client for each app's dynamically assigned main companion port. */
(function () {
    'use strict';

    var PORT_MIN = 8123;
    var PORT_MAX = 8191;
    var CACHE_MS = 10000;
    var PROBE_TIMEOUT_MS = 500;
    var cache = Object.create(null);

    function currentPackageId() {
        try {
            var application = window.tizen && tizen.application;
            var info = application && application.getAppInfo && application.getAppInfo();
            if (info && info.packageId) return String(info.packageId);
            if (info && info.id) return String(info.id).split('.')[0];
        } catch (e) {
            // Browser previews may not expose Tizen application info.
        }
        return '';
    }

    function probe(port, role) {
        return new Promise(function (resolve) {
            var xhr;
            try {
                xhr = new XMLHttpRequest();
                xhr.open('GET', 'http://127.0.0.1:' + port + '/companion-info', true);
                xhr.timeout = PROBE_TIMEOUT_MS;
                xhr.onload = function () {
                    try {
                        var info = JSON.parse(xhr.responseText || '');
                        var assignedPort = Number(info && info.port);
                        if (xhr.status === 200 && info && info.role === role && info.kind === 'main' &&
                                assignedPort === port && info.packageId) {
                            resolve(info);
                        } else resolve(null);
                    } catch (e) {
                        resolve(null);
                    }
                };
                xhr.onerror = function () { resolve(null); };
                xhr.ontimeout = function () { resolve(null); };
                xhr.send();
            } catch (e) {
                resolve(null);
            }
        });
    }

    function scanBatch(ports, offset, role, found) {
        var batch = ports.slice(offset, offset + 8);
        if (!batch.length) return Promise.resolve(found);
        return Promise.all(batch.map(function (port) { return probe(port, role); })).then(function (results) {
            results.forEach(function (info) { if (info) found.push(info); });
            return scanBatch(ports, offset + batch.length, role, found);
        });
    }

    function discoverAll(role, force) {
        var now = Date.now();
        var cached = cache[role];
        if (!force && cached && now - cached.at < CACHE_MS) return Promise.resolve(cached.items.slice());
        var ports = [];
        for (var port = PORT_MIN; port <= PORT_MAX; port++) ports.push(port);
        return scanBatch(ports, 0, role, []).then(function (items) {
            if (!items.length) throw new Error('companion-not-found');
            cache[role] = { items: items, at: Date.now() };
            return items.slice();
        });
    }

    function discover(role) {
        return discoverAll(role).then(function (items) { return items[0].port; });
    }

    function discoverLocal(role) {
        var packageId = currentPackageId();
        return discoverAll(role).then(function (items) {
            if (packageId) {
                for (var i = 0; i < items.length; i++) {
                    if (items[i].packageId === packageId) return items[i].port;
                }
            }
            if (items.length) return items[0].port;
            throw new Error('local-companion-not-found');
        });
    }

    function requestAt(port, method, path, body, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var xhr;
            try {
                xhr = new XMLHttpRequest();
                xhr.open(method, 'http://127.0.0.1:' + port + path, true);
                xhr.timeout = timeoutMs || 120000;
                if (method === 'POST') xhr.setRequestHeader('Content-Type', 'application/json');
                xhr.onload = function () {
                    var data = null;
                    try { data = JSON.parse(xhr.responseText || ''); } catch (e) { /* report below */ }
                    if (xhr.status >= 200 && xhr.status < 300 && data !== null) {
                        resolve(data);
                        return;
                    }
                    var message = data && data.reason ? data.reason : 'companion-http-' + xhr.status;
                    if (data && data.detail) message += ': ' + String(data.detail).slice(0, 100);
                    var error = new Error(message);
                    error.status = xhr.status;
                    reject(error);
                };
                xhr.onerror = function () { reject(new Error('companion-network-error')); };
                xhr.ontimeout = function () { reject(new Error('companion-timeout')); };
                xhr.send(method === 'POST' ? JSON.stringify(body || {}) : null);
            } catch (error) {
                reject(error);
            }
        });
    }

    function request(role, path, method, body, timeoutMs, localOnly) {
        var locate = localOnly ? discoverLocal(role) : discover(role);
        return locate.then(function (port) {
            return requestAt(port, method, path, body, timeoutMs).catch(function (error) {
                if (error.status) throw error;
                delete cache[role];
                var retry = localOnly ? discoverLocal(role) : discover(role);
                return retry.then(function (newPort) {
                    return requestAt(newPort, method, path, body, timeoutMs);
                });
            });
        });
    }

    window.CompanionClient = {
        discover: discover,
        discoverAll: discoverAll,
        discoverLocal: discoverLocal,
        getLocal: function (role, path, timeoutMs) { return request(role, path, 'GET', null, timeoutMs, true); },
        postLocal: function (role, path, body, timeoutMs) { return request(role, path, 'POST', body, timeoutMs, true); },
        get: function (role, path, timeoutMs) { return request(role, path, 'GET', null, timeoutMs, false); },
        post: function (role, path, body, timeoutMs) { return request(role, path, 'POST', body, timeoutMs, false); },
        getAt: function (port, path, timeoutMs) { return requestAt(port, 'GET', path, null, timeoutMs); },
        postAt: function (port, path, body, timeoutMs) { return requestAt(port, 'POST', path, body, timeoutMs); },
        portMin: PORT_MIN,
        portMax: PORT_MAX
    };
})();
