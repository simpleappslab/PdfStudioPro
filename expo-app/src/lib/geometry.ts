import {MARKS, bounds, layerTransform, toPageSpace} from '@core/annot-core.mjs';

import type {PageInfo, PageObject, Point, Quad} from '@/engine/types';

// Objects are stored in the page's own space: points from the top left of the page before it is turned.
export const shownSize = ({w, h, r}: PageInfo) => (r % 180 ? {width: h, height: w} : {width: w, height: h});
export const matrixOf = ({w, h, r}: PageInfo) => layerTransform(r, w, h) as number[];
export const toPage = ({w, h, r}: PageInfo, x: number, y: number) => toPageSpace(r, w, h, x, y) as Point;
export const toShown = (page: PageInfo, [x, y]: Point): Point => {
  const [a, b, c, d, e, f] = matrixOf(page);
  return [a * x + c * y + e, b * x + d * y + f];
};
/** A box in page space, as it appears on the turned page. */
export function shownBox(page: PageInfo, [x, y, w, h]: Quad): Quad {
  const [x1, y1] = toShown(page, [x, y]), [x2, y2] = toShown(page, [x + w, y + h]);
  return [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
}
export function boundsOf(object: PageObject): Quad {
  const [x1, y1, x2, y2] = bounds(object);
  return [x1, y1, x2 - x1, y2 - y1];
}
export const isMark = (object: PageObject) => MARKS.has(object.kind) as boolean;

/** Places a w by h object upright on the turned page with its centre at a shown point. */
export function upright(page: PageInfo, [cx, cy]: Point, w: number, h: number) {
  const [x, y] = toPage(page, cx, cy);
  return {x: x - w / 2, y: y - h / 2, w, h, r: (360 - page.r) % 360};
}
/** The object under a shown point, the topmost first. */
export function objectAt(page: PageInfo, objects: PageObject[], [x, y]: Point, slop = 8) {
  return objects.findLast(object => {
    const boxes = isMark(object) ? object.quads! : [boundsOf(object)];
    return boxes.some(box => {
      const [bx, by, bw, bh] = shownBox(page, box);
      return x >= bx - slop && y >= by - slop && x <= bx + bw + slop && y <= by + bh + slop;
    });
  });
}
