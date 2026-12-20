import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/service/display-state-probe.js', import.meta.url), 'utf8');

function reply(text, type = 2) {
    const body = Buffer.from(text);
    const frame = Buffer.alloc(16 + 4 + body.length + 1);
    frame.set([108, type, 0, 1]);
    frame.writeUInt32LE(4 + body.length + 1, 4);
    frame.writeUInt32LE(1, 8);
    frame.writeUInt32LE(body.length, 16);
    body.copy(frame, 20);
    return frame;
}

function setup({ denied = false, auth = 'OK abcd\r\n', dbusError = false, fragmented = false } = {}) {
    const socket = new EventEmitter();
    const writes = [];
    let destroyed = false;
    socket.destroy = () => { destroyed = true; };
    socket.write = data => {
        writes.push(data);
        const text = data.toString();
        let answer;
        if (text.startsWith('\0AUTH EXTERNAL')) answer = Buffer.from(auth);
        else if (text.includes('Hello')) answer = reply(':1.2');
        else if (text.includes('GetState')) answer = reply(dbusError ? 'Access denied by policy' : 'lcdoff', dbusError ? 3 : 2);
        if (answer) queueMicrotask(() => {
            if (fragmented) for (const byte of answer) socket.emit('data', Buffer.from([byte]));
            else socket.emit('data', answer);
        });
    };
    const ctx = {
        module: { exports: {} }, Buffer, setTimeout, clearTimeout, Date,
        process: { getuid: () => 5001, pid: 123 },
        require(name) {
            if (name === 'fs') return {
                readFileSync(path) { return path === '/proc/self/attr/current' ? 'app-label\n' : ''; },
                statSync() { return { isSocket: () => true }; }
            };
            assert.equal(name, 'net', 'never loads child_process or Vetro');
            return { createConnection(options) {
                assert.equal(options.path, '/var/run/dbus/system_bus_socket');
                queueMicrotask(() => {
                    if (denied) socket.emit('error', { code: 'EACCES', message: 'permission denied' });
                    else socket.emit('connect');
                });
                return socket;
            } };
        }
    };
    vm.runInNewContext(source, ctx);
    return { query: () => new Promise(resolve => ctx.module.exports.query(resolve)), writes, destroyed: () => destroyed };
}

test('direct D-Bus probe sends only Hello and GetState, without spawning a process', async () => {
    const f = setup({ fragmented: true });
    const result = await f.query();
    assert.equal(result.ok, true);
    assert.equal(result.display, 'lcdoff');
    assert.equal(result.via, 'direct-dbus');
    assert.equal(result.stage, 'GetState');
    assert.equal(result.uid, 5001);
    assert.equal(result.label, 'app-label');
    assert.equal(f.writes[0].toString(), '\0AUTH EXTERNAL 35303031\r\n');
    assert.equal(f.writes.length, 4);
    assert.match(f.writes[2].toString(), /Hello/);
    assert.match(f.writes[3].toString(), /GetState/);
    assert.doesNotMatch(f.writes.map(b => b.toString()).join(''), /ChangeState/);
    assert.equal(f.destroyed(), true);
});

test('direct D-Bus probe distinguishes socket denial, authentication and method-call policy', async () => {
    for (const [options, stage, reason] of [
        [{ denied: true }, 'socket', 'EACCES'],
        [{ auth: 'REJECTED EXTERNAL\r\n' }, 'auth', 'auth-rejected'],
        [{ dbusError: true }, 'GetState', 'dbus-error']
    ]) {
        const result = await setup(options).query();
        assert.equal(result.ok, false);
        assert.equal(result.stage, stage);
        assert.equal(result.reason, reason);
    }
});
