import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { TextDecoder, TextEncoder } from 'node:util';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/oda-migration.js', import.meta.url), 'utf8');

function migrationCrypto() {
    const window = {
        crypto: webcrypto,
        TextEncoder,
        TextDecoder,
        btoa: value => Buffer.from(value, 'binary').toString('base64'),
        atob: value => Buffer.from(value, 'base64').toString('binary')
    };
    const context = vm.createContext({ window });
    vm.runInContext(source, context);
    return window.OdaMigrationCrypto;
}

test('Oda migration encrypts credentials and restores the payload with the passphrase', async () => {
    const crypto = migrationCrypto();
    const payload = {
        format: 'arn0plus-settings',
        version: 1,
        createdAt: '2026-12-20T00:00:00.000Z',
        local: {
            'arn0.prefs.v1': JSON.stringify({ wallpaper: { mode: 'live' } }),
            'arn0.subsonic.creds.v1': JSON.stringify({ user: 'private-user', password: 'private-password' })
        },
        pins: []
    };
    const envelope = await crypto.encrypt(payload, 'a-private-passphrase');
    const serialized = JSON.stringify(envelope);
    assert.equal(envelope.format, 'oda-migration-encrypted');
    assert.ok(!serialized.includes('private-user'));
    assert.ok(!serialized.includes('private-password'));
    assert.equal(JSON.stringify(await crypto.decrypt(envelope, 'a-private-passphrase')), JSON.stringify(payload));
});

test('a wrong passphrase and altered ciphertext are rejected', async () => {
    const crypto = migrationCrypto();
    const payload = {
        format: 'arn0plus-settings', version: 1, local: { 'arn0.prefs.v1': '{}' }, pins: []
    };
    const envelope = await crypto.encrypt(payload, 'correct-passphrase');
    await assert.rejects(crypto.decrypt(envelope, 'incorrect-passphrase'));
    const altered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
    await assert.rejects(crypto.decrypt(altered, 'correct-passphrase'));
});

test('migration payload validation rejects unknown storage keys and duplicate pins', () => {
    const crypto = migrationCrypto();
    const base = { format: 'arn0plus-settings', version: 1, local: { 'arn0.prefs.v1': '{}' }, pins: [] };
    assert.equal(crypto.validate(base).version, 1);
    assert.throws(() => crypto.validate({
        ...base, local: { ...base.local, 'arn0.apps.v1': '["stale cache"]' }
    }), err => err.message === 'backup-format');
    assert.throws(() => crypto.validate({
        ...base,
        pins: [
            { key: 'same', type: 'image/jpeg', data: 'AA==' },
            { key: 'same', type: 'image/jpeg', data: 'AA==' }
        ]
    }), err => err.message === 'backup-format');
});
