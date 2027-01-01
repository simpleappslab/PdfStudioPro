import type {Word} from './types';

/** Turns Tesseract's table into words placed as shares of the page. */
export function wordsFromTsv(table: string): Word[] {
  const rows = table.split('\n').map(row => row.split('\t'));
  const page = rows.find(row => row[0] === '1');
  if (!page) return [];
  const width = Number(page[8]), height = Number(page[9]);
  const words: Word[] = [];
  let line = -1, current = '';
  for (const [level, , block, paragraph, row, , left, top, w, h, confidence, ...rest] of rows) {
    const text = rest.join('\t').trim();
    // Specks and shadows come back as very unsure words.
    if (level !== '5' || !text || Number(confidence) < 25) continue;
    const key = [block, paragraph, row].join();
    if (key !== current) { current = key; line++; }
    const x = Number(left), y = Number(top);
    words.push({text, line, box: [x / width, y / height, (x + Number(w)) / width, (y + Number(h)) / height]});
  }
  return words;
}

export function textFromWords(words: Word[]) {
  let text = '', line = 0;
  for (const word of words) {
    if (text) text += word.line === line ? ' ' : '\n';
    text += word.text;
    line = word.line;
  }
  return text;
}
