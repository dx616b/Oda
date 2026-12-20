'use strict';

// Read-only diagnostic: speaks D-Bus over Node's Unix socket API. No executable, root helper,
// Shard, arbitrary address or caller-supplied method. Only Hello and DeviceD.Display.GetState.
var net = require('net');
var fs = require('fs');
var BUS = '/var/run/dbus/system_bus_socket';

function bytes(value) { return new Buffer(value, 'utf8'); }
function zeros(n) { var b = new Buffer(n); b.fill(0); return b; }
function uint(value) { var b = zeros(4); b.writeUInt32LE(value, 0); return b; }
function string(value) { var b = bytes(value); return Buffer.concat([uint(b.length), b, zeros(1)]); }
function method(path, iface, member, destination, serial) {
    var parts = [];
    var size = 0;
    [[1, 'o', path], [2, 's', iface], [3, 's', member], [6, 's', destination]].forEach(function (field) {
        var pad = (8 - size % 8) % 8;
        var b = Buffer.concat([zeros(pad), new Buffer([field[0], 1, field[1].charCodeAt(0), 0]), string(field[2])]);
        parts.push(b);
        size += b.length;
    });
    var fields = Buffer.concat(parts);
    return Buffer.concat([new Buffer([108, 1, 0, 1]), uint(0), uint(serial), uint(fields.length), fields, zeros((8 - size % 8) % 8)]);
}

function query(callback) {
    var started = Date.now();
    var stage = 'socket';
    var socket;
    var buffer = zeros(0);
    var settled = false;
    var timer = setTimeout(function () { finish({ ok: false, reason: 'timeout' }); }, 5000);
    var uid = typeof process.getuid === 'function' ? process.getuid() : null;
    var label = '';
    var inventory = {};
    try { label = fs.readFileSync('/proc/self/attr/current', 'utf8').trim().slice(0, 160); } catch (e) { /* optional diagnostic */ }
    try {
        inventory.sockets = fs.readFileSync('/proc/net/unix', 'utf8').split('\n').filter(function (line) {
            return /dbus|system_bus/i.test(line);
        }).slice(0, 12);
    } catch (e) { inventory.socketListError = e.code || 'unavailable'; }
    inventory.address = process.env && process.env.DBUS_SYSTEM_BUS_ADDRESS || '';
    inventory.paths = {};
    ['/var/run/dbus/system_bus_socket', '/run/dbus/system_bus_socket', '/run/dbus/system_bus_socket_user',
        '/var/run/dbus/system_bus_socket_user'].forEach(function (path) {
        try { inventory.paths[path] = fs.statSync(path).isSocket() ? 'socket' : 'not-socket'; }
        catch (e) { inventory.paths[path] = e.code || 'unavailable'; }
    });
    function finish(result) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (socket) socket.destroy();
        result.via = 'direct-dbus';
        result.stage = stage;
        result.uid = uid;
        result.pid = process.pid;
        result.label = label;
        if (!result.ok) result.inventory = inventory;
        result.elapsedMs = Date.now() - started;
        callback(result);
    }
    function consume(chunk) {
        if (settled) return;
        buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length > 65536) { finish({ ok: false, reason: 'oversized-reply' }); return; }
        if (stage === 'auth') {
            var end = buffer.indexOf ? buffer.indexOf('\r\n') : buffer.toString('utf8').indexOf('\r\n');
            if (end < 0) return;
            var answer = buffer.slice(0, end).toString('utf8');
            buffer = buffer.slice(end + 2);
            if (answer.indexOf('OK ') !== 0) { finish({ ok: false, reason: 'auth-rejected', detail: answer.slice(0, 160) }); return; }
            stage = 'hello';
            socket.write('BEGIN\r\n');
            socket.write(method('/org/freedesktop/DBus', 'org.freedesktop.DBus', 'Hello', 'org.freedesktop.DBus', 1));
        }
        while (!settled && buffer.length >= 16) {
            var little = buffer[0] === 108;
            if (!little && buffer[0] !== 66) { finish({ ok: false, reason: 'invalid-byte-order' }); return; }
            var read = little ? 'readUInt32LE' : 'readUInt32BE';
            var bodySize = buffer[read](4);
            var headerSize = buffer[read](12);
            var bodyAt = 16 + headerSize + (8 - headerSize % 8) % 8;
            var total = bodyAt + bodySize;
            if (total > 65536) { finish({ ok: false, reason: 'oversized-reply' }); return; }
            if (buffer.length < total) return;
            var message = buffer.slice(0, total);
            buffer = buffer.slice(total);
            var type = message[1];
            if (type !== 2 && type !== 3) continue; // bus signals are not method replies
            if (bodySize < 5) { finish({ ok: false, reason: 'invalid-string-reply' }); return; }
            var n = message[read](bodyAt);
            if (n + 5 > bodySize) { finish({ ok: false, reason: 'invalid-string-reply' }); return; }
            var text = message.slice(bodyAt + 4, bodyAt + 4 + n).toString('utf8');
            if (type === 3) { finish({ ok: false, reason: 'dbus-error', detail: text.slice(0, 240) }); return; }
            if (stage === 'hello') {
                stage = 'GetState';
                socket.write(method('/Org/Tizen/System/DeviceD/Display', 'org.tizen.system.deviced.display',
                    'GetState', 'org.tizen.system.deviced', 2));
            } else {
                if (!/^[a-z0-9_ -]{1,24}$/i.test(text)) { finish({ ok: false, reason: 'unexpected-state' }); return; }
                finish({ ok: true, display: text });
            }
        }
    }
    try {
        socket = net.createConnection({ path: BUS });
        socket.on('error', function (error) { finish({ ok: false, reason: error.code || 'socket-error', detail: String(error.message || error).slice(0, 200) }); });
        socket.on('close', function () { if (!settled) finish({ ok: false, reason: 'connection-closed' }); });
        socket.on('connect', function () {
            stage = 'auth';
            socket.write(Buffer.concat([zeros(1), bytes('AUTH EXTERNAL ' + bytes(String(uid)).toString('hex') + '\r\n')]));
        });
        socket.on('data', consume);
    } catch (error) { finish({ ok: false, reason: error.code || 'socket-error', detail: String(error.message || error).slice(0, 200) }); }
}

module.exports = { query: query };
