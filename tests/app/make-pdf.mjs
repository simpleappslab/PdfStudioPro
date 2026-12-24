// Writes the PDF that the app tests open. Usage: node tests/app/make-pdf.mjs <file>
import {writeFile} from 'node:fs/promises';
import {sample} from '../e2e/helpers.mjs';
await writeFile(process.argv[2], await sample({pages: 3}));
