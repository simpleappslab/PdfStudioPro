// Writes a three-page PDF to open on a phone. Usage: node make-pdf.mjs <file.pdf>
import {writeFile} from 'node:fs/promises';

import {PDFDocument, StandardFonts} from 'pdf-lib';

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (let page = 1; page <= 3; page++) doc.addPage([595, 842]).drawText(`Lease agreement, page ${page}`, {x: 60, y: 740, size: 28, font});
await writeFile(process.argv[2], await doc.save());
