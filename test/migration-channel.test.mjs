import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import MigrationChannel from '../src/service/migration-channel.js';

async function start(role, t) {
    const server = MigrationChannel.start(role, { portMin: 0, portMax: 0 });
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
}

function post(url, body, headers = {}) {
    return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body)
    });
}

test('Oda companion fetches the in-memory Arn0+ payload and acknowledges one-time cleanup', async t => {
    const source = await start('arn0plus', t);
    const oda = await start('oda', t);
    const payload = {
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-21T00:00:00.000Z',
        local: { 'arn0.prefs.v1': '{"wallpaper":{}}' },
        pins: []
    };
    const sourcePort = Number(new URL(source).port);

    let response = await post(source + '/migration/prepare', payload);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).expiresInSeconds, 600);

    response = await post(oda + '/migration/fetch', { sourcePort });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), payload);

    response = await post(source + '/migration/peek', {});
    assert.equal(response.status, 200, 'fetch does not discard before Oda successfully imports');

    response = await post(oda + '/migration/complete', { sourcePort });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });

    response = await post(oda + '/migration/fetch', { sourcePort });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { ok: false, reason: 'no-pending-transfer' });
});

test('migration channel rejects invalid payloads and non-loopback origins', async t => {
    const source = await start('arn0plus', t);
    let response = await post(source + '/migration/prepare', { hello: 'world' });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { ok: false, reason: 'invalid-migration-payload' });

    response = await post(source + '/migration/prepare', {}, { Origin: 'https://example.com' });
    assert.equal(response.status, 403);
});
