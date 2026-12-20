import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/oda-migration.js', import.meta.url), 'utf8');

function migrationFormat() {
    const window = {};
    vm.runInNewContext(source, vm.createContext({ window }));
    return window.OdaMigrationFormat;
}

function payload() {
    return {
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-20T00:00:00.000Z',
        local: {
            'arn0.prefs.v1': JSON.stringify({ wallpaper: { mode: 'live' } }),
            'arn0.subsonic.creds.v1': JSON.stringify({ user: 'user', password: 'secret' })
        },
        pins: [{ key: 'pin-1', type: 'image/jpeg', data: 'AAECAw==' }]
    };
}

test('Oda accepts a valid versioned Arn0+ settings and pin backup', () => {
    const format = migrationFormat();
    const value = payload();
    assert.equal(format.validate(value), value);
    assert.ok(format.configKeys.includes('arn0.subsonic.creds.v1'));
});

test('Oda rejects unknown storage keys and malformed preferences', () => {
    const format = migrationFormat();
    assert.throws(() => format.validate({
        ...payload(),
        local: { ...payload().local, 'arn0.apps.v1': '["stale cache"]' }
    }), err => err.message === 'backup-format');
    assert.throws(() => format.validate({
        ...payload(), local: { 'arn0.prefs.v1': '{broken json' }
    }), err => err.message === 'backup-format');
});

test('Oda rejects duplicate or excessive pin entries', () => {
    const format = migrationFormat();
    const duplicate = payload();
    duplicate.pins.push(duplicate.pins[0]);
    assert.throws(() => format.validate(duplicate), err => err.message === 'backup-format');
    assert.throws(() => format.validate({ ...payload(), pins: Array(21).fill(payload().pins[0]) }),
        err => err.message === 'backup-format');
});
