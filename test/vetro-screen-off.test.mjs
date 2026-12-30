import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const ScreenOff = require('../src/service/vetro-screen-off.js');

function fakeVetro(onRun) {
    const seen = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            if (req.method === 'GET' && req.url === '/exec') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ connected: true, agent: { connected: true, pid: 1, uid: 0 } }));
                return;
            }
            seen.push({ method: req.method, url: req.url, body });
            onRun(req, res, body);
        });
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port })));
}

const run = port => new Promise(resolve => ScreenOff.run(port, resolve));
const wake = port => new Promise(resolve => ScreenOff.wake(port, resolve));
const check = port => new Promise(resolve => ScreenOff.status(port, resolve));
const reply = (res, code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };

test('it calls the Shard\'s off route with an empty POST and sends nothing else', async () => {
    const v = await fakeVetro((req, res) => reply(res, 200, { ok: true }));
    try {
        assert.equal(await run(v.port), null);
        assert.equal(v.seen.length, 1);
        assert.equal(v.seen[0].method, 'POST');
        assert.equal(v.seen[0].url, '/plugins/oda/api/off');
        assert.equal(v.seen[0].body, '', 'no command, no key: nothing in the body');
    } finally { v.server.close(); }
});

test('wake notification calls only the Shard wake route with an empty POST', async () => {
    const v = await fakeVetro((req, res) => reply(res, 200, { ok: true, state: 'awake' }));
    try {
        assert.equal(await wake(v.port), null);
        assert.deepEqual(v.seen, [{ method: 'POST', url: '/plugins/oda/api/wake', body: '' }]);
    } finally { v.server.close(); }
});

test('screen off falls back to the existing Arn0+ Shard ID when Oda is not installed', async () => {
    const v = await fakeVetro((req, res) => {
        if (req.url === '/plugins/oda/api/off') { reply(res, 404, { error: 'Not found' }); return; }
        if (req.url === '/plugins/arn0/api/off') { reply(res, 200, { ok: true }); return; }
        reply(res, 404, { error: 'unexpected route' });
    });
    try {
        assert.equal(await run(v.port), null);
        assert.deepEqual(v.seen, [
            { method: 'POST', url: '/plugins/oda/api/off', body: '' },
            { method: 'POST', url: '/plugins/arn0/api/off', body: '' }
        ]);
    } finally { v.server.close(); }
});

test('disabled Oda Shard falls back to an enabled Arn0+ Shard', async () => {
    const v = await fakeVetro((req, res) => {
        if (req.url === '/plugins/oda/api/off') { reply(res, 503, { error: 'Plugin not running' }); return; }
        if (req.url === '/plugins/arn0/api/off') { reply(res, 200, { ok: true }); return; }
        reply(res, 404, { error: 'unexpected route' });
    });
    try { assert.equal(await run(v.port), null); } finally { v.server.close(); }
});

test('status identifies the legacy Arn0+ Shard when it provides the connection', async () => {
    const v = await fakeVetro((req, res) => {
        if (req.url === '/plugins/oda/api/status') { reply(res, 404, { error: 'Not found' }); return; }
        if (req.url === '/plugins/arn0/api/status') {
            reply(res, 200, { ok: true, version: '0.1.2', state: 'awake' });
            return;
        }
        reply(res, 404, { error: 'unexpected route' });
    });
    try {
        assert.deepEqual(await check(v.port), {
            ok: true, state: 'awake', version: '0.1.2', shardId: 'arn0', shardName: 'Arn0+'
        });
        assert.deepEqual(v.seen.map(request => request.url), [
            '/plugins/oda/api/status', '/plugins/arn0/api/status'
        ]);
    } finally { v.server.close(); }
});

test('status check verifies the Oda Shard without issuing a screen-off command', async () => {
    const v = await fakeVetro((req, res) => {
        if (req.method === 'GET' && req.url === '/plugins/oda/api/status') {
            reply(res, 200, { ok: true, version: '0.1.2', state: 'unknown' });
            return;
        }
        reply(res, 404, { error: 'unexpected route' });
    });
    try {
        assert.deepEqual(await check(v.port), {
            ok: true, state: 'unknown', version: '0.1.2', shardId: 'oda', shardName: 'Oda'
        });
        assert.deepEqual(v.seen, [{ method: 'GET', url: '/plugins/oda/api/status', body: '' }]);
    } finally { v.server.close(); }
});

test('status distinguishes a missing or disabled Oda Shard', async () => {
    for (const [code, reason] of [[404, 'no-shard'], [503, 'shard-off']]) {
        const v = await fakeVetro((req, res) => reply(res, code, { error: 'Plugin response' }));
        const expected = { ok: false, reason };
        if (reason === 'shard-off') expected.shardId = 'oda';
        try { assert.deepEqual(await check(v.port), expected); } finally { v.server.close(); }
    }
});

test('every answer from Vetro or the Shard has its own reason', async () => {
    const cases = [
        [404, { error: 'Not found' }, 'no-shard'],
        [503, { error: 'Plugin not running' }, 'shard-off'],
        [503, { ok: false, reason: 'agent-unavailable' }, 'agent-unavailable'],
        [502, { ok: false, reason: 'refused' }, 'vetro-refused'],
        [403, {}, 'vetro-http-403'],
        [200, { ok: false }, 'vetro-refused']
    ];
    for (const [code, body, expected] of cases) {
        const v = await fakeVetro((req, res) => reply(res, code, body));
        try { assert.equal(await run(v.port), expected, code + ' ' + JSON.stringify(body)); } finally { v.server.close(); }
    }
});

test('an agent that never answers does not hang the saver: it gives up after the timeout', async () => {
    const v = await fakeVetro(() => { /* never answers */ });
    const started = Date.now();
    try {
        assert.equal(await run(v.port), 'vetro-no-answer');
        const took = Date.now() - started;
        assert.ok(took >= ScreenOff.REQUEST_TIMEOUT_MS - 100 && took < ScreenOff.REQUEST_TIMEOUT_MS + 1500, 'took ' + took);
    } finally { v.server.closeAllConnections && v.server.closeAllConnections(); v.server.close(); }
});

test('no Vetro at all is reported, not thrown', async () => {
    assert.equal(await run(1999), 'vetro-not-found');
});

test('it needs no healthy root agent to find Vetro: only the instant status route is used', async () => {
    const hits = [];
    const server = http.createServer((req, res) => {
        hits.push(req.method + ' ' + req.url);
        if (req.url === '/exec' && req.method === 'GET') { res.end('{"connected":true,"agent":{}}'); return; }
        if (req.url === '/plugins/oda/api/off') { reply(res, 200, { ok: true }); return; }
        /* /monitor and anything else would hang, like Vetro with a stuck agent */
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        assert.equal(await run(server.address().port), null);
        assert.deepEqual(hits, ['GET /exec', 'POST /plugins/oda/api/off']);
    } finally { server.close(); }
});

test('a local server that is not Vetro never receives the Shard call', async () => {
    const hits = [];
    const server = http.createServer((req, res) => { hits.push(req.method + ' ' + req.url); res.end('{"hello":"world"}'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        assert.equal(await run(server.address().port), 'vetro-not-found');
        assert.ok(hits.every(h => h === 'GET /exec'), hits.join());
    } finally { server.close(); }
});

test('the Oda Shard is preferred and Arn0+ remains a supported fallback', () => {
    assert.equal(ScreenOff.SHARD_ID, 'oda');
    assert.deepEqual(ScreenOff.SHARD_IDS, ['oda', 'arn0']);
});
