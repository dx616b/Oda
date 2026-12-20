// Rasterizes src/icon.svg to the 512x512 PNG required by the Tizen widget.
// Skips when src/icon.png already exists unless FORCE=1 (build.sh calls this only when missing).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const source = resolve(import.meta.dirname, '..', 'src', 'icon.svg');
const out = resolve(import.meta.dirname, '..', 'src', 'icon.png');
if (existsSync(out) && process.env.FORCE !== '1') {
    console.log('Keeping existing', out, '(set FORCE=1 to overwrite)');
    process.exit(0);
}

const svg = readFileSync(source, 'utf8');
const png = new Resvg(svg, { fitTo: { mode: 'width', value: 512 } }).render().asPng();
writeFileSync(out, png);
console.log('Wrote', out, 'from', source);
