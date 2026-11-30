import { cp, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

await cp('../source/pdf-site', 'www', { recursive: true });
await build({ entryPoints: ['export.js'], outfile: 'www/native-export.mjs', bundle: true, format: 'esm' });

const renderer = 'www/pdf-studio.mjs';
const text = await readFile(renderer, 'utf8');
const start = text.indexOf('function download(data, name, type');
const end = text.indexOf('\nfunction stem()', start);
if (start < 0 || end < 0) throw Error('Could not locate the PDF export adapter.');
const adapter = `function download(data, name, type = 'application/pdf') {
  shareExport(data, name, type, message => status(message));
}
`;
await writeFile(renderer, "import { shareExport } from './native-export.mjs';\n" +
  text.slice(0, start) + adapter + text.slice(end));
