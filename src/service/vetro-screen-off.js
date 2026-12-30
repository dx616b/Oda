'use strict';

var http = require('http');
var os = require('os');
var VetroMemory = require('./vetro-memory.js');

// The Oda and Arn0+ Shards expose the same fixed Picture Off API. Prefer Oda's plugin ID, then
// fall back to Arn0+'s existing ID so migrating users need not install a second Shard.
var SHARD_IDS = ['oda', 'arn0'];
var SHARD_NAMES = { oda: 'Oda', arn0: 'Arn0+' };
var SHARD_ID = SHARD_IDS[0];
var OFF_PATH = '/plugins/' + SHARD_ID + '/api/off';
var WAKE_PATH = '/plugins/' + SHARD_ID + '/api/wake';
var STATUS_PATH = '/plugins/' + SHARD_ID + '/api/status';
var REQUEST_TIMEOUT_MS = 10000;
var PROBE_TIMEOUT_MS = 800;
var DISCOVERY_TIMEOUT_MS = 6000;

// What a Shard answer means. A Shard that is not installed is a 404; one that is installed but
// switched off in Vetro answers 503 "Plugin not running".
function reasonOf(statusCode, text) {
    var value = null;
    try { value = JSON.parse(text); } catch (e) { value = null; }
    var named = value && typeof value.reason === 'string' && /^[a-z-]{1,24}$/.test(value.reason) ? value.reason : null;
    if (statusCode === 200) return value && value.ok === true ? null : 'vetro-refused';
    if (statusCode === 404) return 'no-shard';
    if (named === 'agent-unavailable') return 'agent-unavailable';
    if (named === 'refused') return 'vetro-refused';
    if (statusCode === 503) return 'shard-off';
    return 'vetro-http-' + statusCode;
}

function call(endpoint, method, path, callback) {
    var done = false;
    var req = null;
    var timer = setTimeout(function () {
        if (req) req.abort();
        finish('vetro-no-answer', null);
    }, REQUEST_TIMEOUT_MS);
    function finish(reason, text) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        callback(reason, text);
    }
    try {
        req = http.request({
            host: endpoint.host,
            port: endpoint.port,
            path: path,
            method: method,
            headers: method === 'POST' ? { 'Content-Length': 0 } : { Accept: 'application/json' }
        }, function (response) {
            var text = '';
            response.setEncoding('utf8');
            response.on('data', function (chunk) { if (text.length < 4096) text += chunk; });
            response.on('end', function () {
                var reason = reasonOf(response.statusCode, text);
                finish(reason, text);
            });
            response.on('error', function () { finish('vetro-response-error', null); });
        });
        req.on('error', function () { finish('vetro-unreachable', null); });
        req.end();
    } catch (e) {
        finish('vetro-request-error', null);
    }
}

// Probe Oda's Shard ID first and use Arn0+'s ID when Oda is not installed or enabled. Requests
// remain fixed to the documented status/off/wake routes and never carry a command or user data.
function callShard(endpoint, method, action, callback) {
    var disabledId = null;
    function attempt(index) {
        var id = SHARD_IDS[index];
        call(endpoint, method, '/plugins/' + id + '/api/' + action, function (reason, text) {
            if (reason === 'shard-off' || reason === 'no-shard') {
                if (reason === 'shard-off' && !disabledId) disabledId = id;
                if (index + 1 < SHARD_IDS.length) {
                    attempt(index + 1);
                    return;
                }
                callback(disabledId ? 'shard-off' : 'no-shard', null, disabledId);
                return;
            }
            callback(reason, text, id);
        });
    }
    attempt(0);
}

// Finds Vetro by its agent status route, which answers at once and does not need the root agent
// to be healthy (the monitor route the RAM readings use waits for the agent). Only the ports Vetro
// is known to use are tried, and only a JSON answer shaped like Vetro's is accepted before anything
// else is sent, so an unrelated local server never gets a request.
function looksLikeVetro(text) {
    var value;
    try { value = JSON.parse(text); } catch (e) { return null; }
    if (!value || typeof value.connected !== 'boolean' || typeof value.agent !== 'object') return null;
    return true;
}

function probe(endpoint, callback) {
    var done = false;
    var req = null;
    var timer = setTimeout(function () {
        if (req) req.abort();
        finish(null);
    }, PROBE_TIMEOUT_MS);
    function finish(found) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        callback(found);
    }
    try {
        req = http.get({ host: endpoint.host, port: endpoint.port, path: '/exec', headers: { Accept: 'application/json' } }, function (response) {
            var text = '';
            response.setEncoding('utf8');
            response.on('data', function (chunk) { if (text.length < 4096) text += chunk; });
            response.on('end', function () { finish(response.statusCode === 200 ? looksLikeVetro(text) : null); });
            response.on('error', function () { finish(null); });
        });
        req.on('error', function () { finish(null); });
    } catch (e) {
        finish(null);
    }
}

// callback(endpoint) with the endpoint ({host, port}) of the Vetro that answered, or null when none did.
function find(customPort, callback) {
    var endpoints;
    try { endpoints = VetroMemory.endpointCandidates(os.networkInterfaces(), customPort); }
    catch (e) { endpoints = VetroMemory.endpointCandidates({}, customPort); }
    var finished = false;
    var deadline = setTimeout(function () { end(null, null); }, DISCOVERY_TIMEOUT_MS);
    function end(endpoint) {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        callback(endpoint);
    }
    function attempt(index) {
        if (finished) return;
        if (index >= endpoints.length) {
            end(null, null);
            return;
        }
        probe(endpoints[index], function (found) {
            if (finished) return;
            if (found) end(endpoints[index]);
            else attempt(index + 1);
        });
    }
    attempt(0);
}

// Safe availability check: reads Shard status without issuing a screen-off command.
function status(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) {
            callback({ ok: false, reason: 'vetro-not-found' });
            return;
        }
        callShard(endpoint, 'GET', 'status', function (reason, text, shardId) {
            if (reason) {
                var failure = { ok: false, reason: reason };
                if (shardId) failure.shardId = shardId;
                callback(failure);
                return;
            }
            var value;
            try { value = JSON.parse(text || ''); } catch (e) { value = null; }
            if (!value || value.ok !== true) {
                callback({ ok: false, reason: 'vetro-refused' });
                return;
            }
            callback({ ok: true, state: value.state || 'unknown', version: value.version || null,
                shardId: shardId, shardName: SHARD_NAMES[shardId] || 'Vetro' });
        });
    });
}

// callback(reason) is null when either supported Shard turned the screen off. Reasons: 'vetro-not-found',
// 'no-shard' (neither ID is installed), 'shard-off' (neither is enabled), 'agent-unavailable', ...
function run(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) callback('vetro-not-found');
        else callShard(endpoint, 'POST', 'off', function (reason) { callback(reason); });
    });
}

// Best-effort notification: the app calls this after it receives a key following screen-off.
function wake(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) callback('vetro-not-found');
        else callShard(endpoint, 'POST', 'wake', function (reason) { callback(reason); });
    });
}

module.exports = {
    run: run,
    wake: wake,
    status: status,
    SHARD_ID: SHARD_ID,
    SHARD_IDS: SHARD_IDS.slice(),
    OFF_PATH: OFF_PATH,
    WAKE_PATH: WAKE_PATH,
    STATUS_PATH: STATUS_PATH,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
