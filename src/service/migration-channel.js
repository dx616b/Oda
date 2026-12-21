'use strict';

var http = require('http');

var PORT_MIN = 8123;
var PORT_MAX = 8191;
var MAX_BODY_BYTES = 68 * 1024 * 1024;
var TRANSFER_TTL_MS = 10 * 60 * 1000;

function json(res, status, value, origin) {
    var headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (origin) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers.Vary = 'Origin';
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(value));
}

function rawJson(res, status, body, origin) {
    var headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (origin) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers.Vary = 'Origin';
    }
    res.writeHead(status, headers);
    res.end(body);
}

function isLoopbackHost(value) {
    var host = String(value || '').toLowerCase().replace(/:\d+$/, '');
    return host === '127.0.0.1' || host === 'localhost';
}

function allowedOrigin(origin) {
    return !origin || origin === 'null' || !/^https?:\/\//i.test(origin);
}

function readBody(req, maxBytes, callback) {
    var chunks = [];
    var size = 0;
    var tooLarge = Number(req.headers && req.headers['content-length']) > maxBytes;
    var settled = false;
    function finish(error, body) {
        if (settled) return;
        settled = true;
        callback(error, body);
    }
    req.on('data', function (chunk) {
        if (tooLarge) return;
        size += chunk.length;
        if (size > maxBytes) {
            tooLarge = true;
            chunks = [];
            return;
        }
        chunks.push(chunk);
    });
    req.on('end', function () {
        if (tooLarge) {
            finish(new Error('body-too-large'));
            return;
        }
        finish(null, Buffer.concat(chunks, size));
    });
    req.on('error', function (error) { finish(error); });
}

function sourcePortFrom(body) {
    var data;
    try { data = JSON.parse(body.toString('utf8')); } catch (e) { return null; }
    var port = Number(data && data.sourcePort);
    return isFinite(port) && Math.floor(port) === port && port >= 1024 && port <= 65535 ? port : null;
}

function requestLocal(port, path, method, maxBytes, callback) {
    var chunks = [];
    var size = 0;
    var settled = false;
    var request;
    function finish(error, status, body) {
        if (settled) return;
        settled = true;
        callback(error, status, body);
    }
    try {
        request = http.request({
            host: '127.0.0.1',
            port: port,
            path: path,
            method: method,
            headers: { 'Content-Length': 0 }
        }, function (response) {
            response.on('data', function (chunk) {
                if (settled) return;
                size += chunk.length;
                if (size > maxBytes) {
                    request.destroy(new Error('response-too-large'));
                    return;
                }
                chunks.push(chunk);
            });
            response.on('end', function () {
                finish(null, response.statusCode || 500, Buffer.concat(chunks, size));
            });
        });
        request.setTimeout(120000, function () { request.destroy(new Error('source-timeout')); });
        request.on('error', function (error) { finish(error); });
        request.end();
    } catch (error) {
        finish(error);
    }
}

function forwardToSource(port, path, res, origin, returnPayload) {
    requestLocal(port, '/companion-info', 'GET', 2048, function (infoError, infoStatus, infoBody) {
        if (infoError || infoStatus !== 200) {
            var infoDetail = infoError ? String(infoError.code || infoError.message || infoError) : 'HTTP ' + infoStatus;
            console.error('Migration source companion discovery failed:', infoDetail);
            json(res, 503, { ok: false, reason: 'source-companion-unreachable', detail: infoDetail }, origin);
            return;
        }
        var info;
        try { info = JSON.parse(infoBody.toString('utf8')); } catch (e) { info = null; }
        if (!info || info.role !== 'arn0plus' || info.kind !== 'main') {
            json(res, 404, { ok: false, reason: 'arn0plus-companion-not-found' }, origin);
            return;
        }
        requestLocal(port, path, 'POST', MAX_BODY_BYTES, function (error, status, body) {
            if (error) {
                var detail = String(error.code || error.message || error);
                console.error('Migration source transfer request failed:', detail);
                json(res, 503, { ok: false, reason: 'source-companion-unreachable', detail: detail }, origin);
                return;
            }
            if (status < 200 || status >= 300) {
                var errorBody;
                try { errorBody = JSON.parse(body.toString('utf8')); } catch (e) { errorBody = null; }
                json(res, status, errorBody && errorBody.reason ? errorBody : { ok: false, reason: 'source-transfer-unavailable' }, origin);
                return;
            }
            if (returnPayload) rawJson(res, 200, body, origin);
            else json(res, 200, { ok: true }, origin);
        });
    });
}

function createHandler(role) {
    var pendingPayload = null;
    var expiresAt = 0;
    var expiryTimer = null;

    function clearPending() {
        pendingPayload = null;
        expiresAt = 0;
        if (expiryTimer) clearTimeout(expiryTimer);
        expiryTimer = null;
    }

    function handle(req, res, origin) {
        if (role === 'arn0plus' && req.method === 'POST' && req.url === '/migration/prepare') {
            readBody(req, MAX_BODY_BYTES, function (error, body) {
                if (error) {
                    json(res, error.message === 'body-too-large' ? 413 : 400,
                        { ok: false, reason: error.message }, origin);
                    return;
                }
                var prefix = body.toString('utf8', 0, Math.min(body.length, 256));
                if (!/^\s*\{\s*"format"\s*:\s*"arn0plus-settings"\s*,\s*"version"\s*:\s*1\s*,/.test(prefix)) {
                    json(res, 400, { ok: false, reason: 'invalid-migration-payload' }, origin);
                    return;
                }
                clearPending();
                pendingPayload = body;
                expiresAt = Date.now() + TRANSFER_TTL_MS;
                expiryTimer = setTimeout(clearPending, TRANSFER_TTL_MS);
                json(res, 200, { ok: true, expiresInSeconds: TRANSFER_TTL_MS / 1000 }, origin);
            });
            return true;
        }
        if (role === 'arn0plus' && req.method === 'POST' && req.url === '/migration/peek') {
            req.resume();
            if (!pendingPayload || Date.now() >= expiresAt) {
                clearPending();
                json(res, 404, { ok: false, reason: 'no-pending-transfer' }, origin);
                return true;
            }
            rawJson(res, 200, pendingPayload, origin);
            return true;
        }
        if (role === 'arn0plus' && req.method === 'POST' &&
                (req.url === '/migration/complete' || req.url === '/migration/discard')) {
            req.resume();
            clearPending();
            json(res, 200, { ok: true }, origin);
            return true;
        }
        if (role === 'oda' && req.method === 'POST' &&
                (req.url === '/migration/fetch' || req.url === '/migration/complete' || req.url === '/migration/discard')) {
            readBody(req, 2048, function (error, body) {
                if (error) {
                    json(res, 400, { ok: false, reason: 'invalid-source-companion' }, origin);
                    return;
                }
                var sourcePort = sourcePortFrom(body);
                if (sourcePort === null) {
                    json(res, 400, { ok: false, reason: 'invalid-source-companion' }, origin);
                    return;
                }
                var path = req.url === '/migration/fetch' ? '/migration/peek' : req.url;
                forwardToSource(sourcePort, path, res, origin, req.url === '/migration/fetch');
            });
            return true;
        }
        return false;
    }

    return { handle: handle, close: clearPending };
}

function listenInRange(server, portMin, portMax) {
    function listen(port) {
        function failed(error) {
            server.removeListener('listening', ready);
            if (error && error.code === 'EADDRINUSE' && port < portMax) {
                listen(port + 1);
                return;
            }
            console.error('Migration companion could not bind:', error && error.message);
        }
        function ready() {
            server.removeListener('error', failed);
            console.log('Migration companion listening on 127.0.0.1:' + server.address().port);
        }
        server.once('error', failed);
        server.once('listening', ready);
        server.listen(port, '127.0.0.1');
    }
    listen(portMin);
}

function start(role, options) {
    options = options || {};
    var portMin = options.portMin === undefined ? PORT_MIN : options.portMin;
    var portMax = options.portMax === undefined ? PORT_MAX : options.portMax;
    var channel = createHandler(role);
    var server = http.createServer(function (req, res) {
        var origin = req.headers && req.headers.origin;
        if (!isLoopbackHost(req.headers && req.headers.host) || !allowedOrigin(origin)) {
            json(res, 403, { ok: false }, null);
            return;
        }
        if (req.method === 'OPTIONS') {
            var headers = { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' };
            if (origin) {
                headers['Access-Control-Allow-Origin'] = origin;
                headers.Vary = 'Origin';
            }
            res.writeHead(204, headers);
            res.end();
            return;
        }
        if (req.method === 'GET' && req.url === '/companion-info') {
            json(res, 200, { ok: true, role: role, kind: 'main', port: server.address() && server.address().port }, origin);
            return;
        }
        if (!channel.handle(req, res, origin)) json(res, 404, { ok: false }, origin);
    });
    server.on('close', channel.close);
    listenInRange(server, portMin, portMax);
    return server;
}

module.exports = {
    createHandler: createHandler,
    start: start,
    portMin: PORT_MIN,
    portMax: PORT_MAX,
    maxBodyBytes: MAX_BODY_BYTES,
    transferTtlMs: TRANSFER_TTL_MS
};
