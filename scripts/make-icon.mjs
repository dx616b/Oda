// Copies the approved Oda icon master into the Tizen widget's expected location.
// Skips when src/icon.png already exists unless FORCE=1.
import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve(import.meta.dirname, '..', 'assets', 'oda-icon.png');
const out = resolve(import.meta.dirname, '..', 'src', 'icon.png');
if (existsSync(out) && process.env.FORCE !== '1') {
    console.log('Keeping existing', out, '(set FORCE=1 to overwrite)');
    process.exit(0);
}

copyFileSync(source, out);
console.log('Copied', source, 'to', out);
