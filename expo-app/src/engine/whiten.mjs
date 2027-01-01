/**
 * The phone app's Auto look for scans, in place: paper becomes white and ink gets darker.
 * Each colour is measured against the paper's own, so cream paper or warm light does not turn yellow.
 * @param {{data: Uint8ClampedArray}} image
 */
export function whiten({data}) {
  const count = new Uint32Array(256);
  const light = i => Math.round(data[i] * .299 + data[i + 1] * .587 + data[i + 2] * .114);
  for (let i = 0; i < data.length; i += 4) count[light(i)]++;
  const level = share => {
    let left = data.length / 4 * share, value = 0;
    while (value < 255 && (left -= count[value]) > 0) value++;
    return value;
  };

  const bright = level(.8), paper = [0, 0, 0];
  let pixels = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (light(i) < bright) continue;
    for (let k = 0; k < 3; k++) paper[k] += data[i + k];
    pixels++;
  }
  // A page that is truly coloured, such as a poster, keeps its colour.
  const strongest = Math.max(...paper) / pixels;
  const white = paper.map(sum => Math.max(sum / pixels, strongest * .75, 1) * .97);
  // A page with little writing has almost no dark part, so its paper must not be taken for ink.
  const black = Math.min(level(.02) / Math.max(bright, 1), .4);

  for (let i = 0; i < data.length; i += 4) {
    for (let k = 0; k < 3; k++) data[i + k] = (data[i + k] / white[k] - black) / (1 - black) * 255;
  }
}
