export async function makeSamplePdf({ PDFDocument, StandardFonts, rgb }) {
  const doc = await PDFDocument.create();
  doc.setTitle('Northline Studio - Invoice 1042');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.1, .13, .23);
  const indigo = rgb(.27, .22, .75);
  const surface = rgb(.94, .94, .99);
  const text = (page, value, x, y, size = 12, strong = false) =>
    page.drawText(value, { x, y, size, font: strong ? bold : regular, color: ink });
  const sheet = (label, n) => {
    const page = doc.addPage([550, 690]);
    page.drawRectangle({ x: 0, y: 675, width: 550, height: 15, color: indigo });
    text(page, 'NORTHLINE STUDIO', 42, 627, 14, true);
    text(page, label, 42, 572, 30, true);
    text(page, 'Sample document for PDF Studio Pro', 42, 37, 10);
    text(page, n + ' / 2', 480, 37, 10);
    return page;
  };

  const invoice = sheet('Invoice 1042', 1);
  text(invoice, 'Billed to Alder & Pine Books', 42, 537, 13);
  text(invoice, 'Issued November 30, 2026', 42, 515, 11);
  invoice.drawRectangle({ x: 42, y: 446, width: 466, height: 36, color: surface });
  text(invoice, 'Description', 54, 459, 12, true);
  text(invoice, 'Amount', 423, 459, 12, true);
  [
    ['Seasonal catalogue layout', '$850.00'],
    ['Print-ready file preparation', '$240.00'],
    ['Illustration cleanup', '$160.00'],
  ].forEach(([name, amount], index) => {
    const y = 410 - index * 36;
    text(invoice, name, 54, y);
    text(invoice, amount, 423, y);
  });
  text(invoice, 'Total due', 54, 264, 15, true);
  text(invoice, '$1,250.00', 407, 264, 15, true);

  const notes = sheet('Project notes', 2);
  text(notes, 'Winter catalogue', 42, 530, 15, true);
  text(notes, 'Review the cover layout and the print-ready export before approval.', 42, 498);
  text(notes, 'Delivery includes a press PDF and a smaller proof for email review.', 42, 474);
  text(notes, 'The customer and amounts in this document are fictional.', 42, 402, 11);
  return doc.save();
}
