/* Runtime discovery and HTTP client for the migration companion channel. */
(function () {
    'use strict';

    var PORT_MIN = 8130;
    var PORT_MAX = 8191;
    var CACHE_MS = 15000;
    var PROBE_TIMEOUT_MS = 500;
    var cache = Object.create(null);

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
                        resolve(xhr.status === 200 && info && info.role === role && assignedPort === port
                            ? assignedPort : null);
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

    function scanBatch(ports, offset, role) {
        var batch = ports.slice(offset, offset + 8);
        if (!batch.length) return Promise.reject(new Error('companion-not-found'));
        return Promise.all(batch.map(function (port) { return probe(port, role); })).then(function (results) {
            for (var i = 0; i < results.length; i++) {
                if (results[i] !== null) {
                    cache[role] = { port: results[i], at: Date.now() };
                    return results[i];
                }
            }
            return scanBatch(ports, offset + batch.length, role);
        });
    }

    function discover(role, force) {
        var saved = cache[role];
        if (!force && saved && Date.now() - saved.at < CACHE_MS) return Promise.resolve(saved.port);
        var ports = [];
        for (var port = PORT_MIN; port <= PORT_MAX; port++) ports.push(port);
        return scanBatch(ports, 0, role);
    }

    function requestAt(port, path, body, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var xhr;
            try {
                xhr = new XMLHttpRequest();
                xhr.open('POST', 'http://127.0.0.1:' + port + path, true);
                xhr.timeout = timeoutMs || 120000;
                xhr.setRequestHeader('Content-Type', 'application/json');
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
                xhr.send(JSON.stringify(body || {}));
            } catch (error) {
                reject(error);
            }
        });
    }

    function post(role, path, body, timeoutMs) {
        return discover(role).then(function (port) {
            return requestAt(port, path, body, timeoutMs).catch(function (error) {
                if (error.status) throw error;
                delete cache[role];
                return discover(role, true).then(function (newPort) {
                    return requestAt(newPort, path, body, timeoutMs);
                });
            });
        });
    }

    window.CompanionClient = {
        discover: discover,
        post: post,
        portMin: PORT_MIN,
        portMax: PORT_MAX
    };
})();
