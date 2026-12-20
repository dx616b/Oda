import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import MigrationChannel from '../src/service/migration-channel.js';

const source = readFileSync(new URL('../src/js/companion-client.js', import.meta.url), 'utf8');

function setup(services) {
    const requests = [];
    class FakeXHR {
        open(method, url) { this.method = method; this.url = new URL(url); }
        setRequestHeader() {}
        send(body) {
            requests.push({ method: this.method, port: Number(this.url.port), path: this.url.pathname, body });
            const service = services[Number(this.url.port)];
            if (!service) {
                queueMicrotask(() => this.onerror && this.onerror());
                return;
            }
            if (this.method === 'GET' && this.url.pathname === '/companion-info') {
                this.status = 200;
                this.responseText = JSON.stringify({ ok: true, role: service.role, port: Number(this.url.port) });
            } else {
                const result = service.post ? service.post(this.url.pathname, JSON.parse(body)) : { ok: true };
                this.status = 200;
                this.responseText = JSON.stringify(result);
            }
            queueMicrotask(() => this.onload && this.onload());
        }
    }
    const context = vm.createContext({ XMLHttpRequest: FakeXHR, Promise, Date, JSON, Object, Array, String });
    context.window = context;
    vm.runInContext(source, context);
    return { client: context.CompanionClient, requests };
}

test('companion client discovers runtime-assigned ports by role and posts to the discovered service', async () => {
    const f = setup({
        8131: { role: 'arn0plus' },
        8134: { role: 'oda', post: (path, body) => ({ ok: true, path, sourcePort: body.sourcePort }) }
    });
    assert.equal(f.client.portMin, MigrationChannel.portMin);
    assert.equal(f.client.portMax, MigrationChannel.portMax);
    assert.equal(await f.client.discover('arn0plus'), 8131);
    const response = await f.client.post('oda', '/migration/fetch', { sourcePort: 8131 }, 1000);
    assert.deepEqual(response, { ok: true, path: '/migration/fetch', sourcePort: 8131 });
    assert.ok(f.requests.some(request => request.port === 8131 && request.path === '/companion-info'));
    assert.ok(f.requests.some(request => request.port === 8134 && request.path === '/migration/fetch'));
});

test('companion discovery ignores other roles and rejects when none is running', async () => {
    const f = setup({ 8130: { role: 'oda' } });
    await assert.rejects(f.client.discover('arn0plus'), /companion-not-found/);
});
