import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/companion-client.js', import.meta.url), 'utf8');

function setup(services, appInfo) {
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
                this.responseText = JSON.stringify({
                    ok: true,
                    role: service.role,
                    kind: 'main',
                    packageId: service.packageId,
                    port: Number(this.url.port)
                });
            } else {
                const result = service.request ? service.request(this.url.pathname, body ? JSON.parse(body) : null) : { ok: true };
                this.status = 200;
                this.responseText = JSON.stringify(result);
            }
            queueMicrotask(() => this.onload && this.onload());
        }
    }
    const tizen = appInfo ? { application: { getAppInfo: () => appInfo } } : undefined;
    const context = vm.createContext({ XMLHttpRequest: FakeXHR, Promise, Date, JSON, Object, Array, String, tizen });
    context.window = context;
    vm.runInContext(source, context);
    return { client: context.CompanionClient, requests };
}

test('client uses the dynamically discovered companion for resource reads and local actions', async () => {
    const f = setup({
        8131: { role: 'arn0plus', packageId: 'kBn5NKgoTy' },
        8134: { role: 'oda', packageId: 'OdaTVApp00', request: path => ({ ok: true, path }) }
    }, { id: 'OdaTVApp00.Launcher', packageId: 'OdaTVApp00' });
    assert.equal(f.client.portMin, 8123);
    assert.equal(f.client.portMax, 8191);
    assert.equal(await f.client.discoverLocal('oda'), 8134);
    assert.deepEqual(await f.client.getLocal('oda', '/cpu', 1000), { ok: true, path: '/cpu' });
    assert.deepEqual(await f.client.postLocal('oda', '/screen-wake', {}, 1000), { ok: true, path: '/screen-wake' });
    assert.ok(f.requests.some(request => request.port === 8134 && request.path === '/cpu'));
    assert.equal(f.requests.some(request => request.port === 8131 && request.path !== '/companion-info'), false);
});

test('local discovery selects this package among same-role companions', async () => {
    const f = setup({
        8123: { role: 'arn0plus', packageId: 'Arn0Lnchr0' },
        8124: { role: 'arn0plus', packageId: 'kBn5NKgoTy' }
    }, { id: 'kBn5NKgoTy.Launcher', packageId: 'kBn5NKgoTy' });
    assert.equal(await f.client.discoverLocal('arn0plus'), 8124);
});

test('local discovery accepts the only same-role companion when Tizen reports a generic package id', async () => {
    const f = setup({
        8131: { role: 'arn0plus', packageId: 'wgt' },
        8134: { role: 'oda', packageId: 'wgt' }
    }, { id: 'kBn5NKgoTy.Launcher', packageId: 'kBn5NKgoTy' });
    assert.equal(await f.client.discoverLocal('arn0plus'), 8131);
});

test('local discovery refuses ambiguous same-role companions instead of choosing another installation', async () => {
    const f = setup({
        8131: { role: 'arn0plus', packageId: 'wgt' },
        8134: { role: 'arn0plus', packageId: 'wgt' }
    }, { id: 'kBn5NKgoTy.Launcher', packageId: 'kBn5NKgoTy' });
    await assert.rejects(f.client.discoverLocal('arn0plus'), /local-companion-identity-unavailable/);
});

test('local companion discovery ignores other roles and rejects when none is running', async () => {
    const f = setup({ 8130: { role: 'oda', packageId: 'OdaTVApp00' } });
    await assert.rejects(f.client.discoverLocal('arn0plus'), /companion-not-found/);
});

test('companion client exposes only own-companion discovery and requests', () => {
    const f = setup({});
    assert.deepEqual(Object.keys(f.client).sort(), ['discoverLocal', 'getLocal', 'portMax', 'portMin', 'postLocal']);
});
