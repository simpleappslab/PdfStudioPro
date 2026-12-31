// Everything added to a page. Positions are fractions of the page as it is seen, from the top left.
export type Point = [number, number];
type Base = { id: string; page: number };
export type InkMark = Base & { type: 'ink'; points: Point[] };
export type HighlightMark = Base & { type: 'highlight'; x: number; y: number; w: number; h: number };
export type TextMark = Base & { type: 'text'; x: number; y: number; text: string; size: number; bold: boolean };
export type SignMark = Base & { type: 'sign'; x: number; y: number; w: number; ratio: number; strokes: Point[][]; color: string };
export type Mark = InkMark | HighlightMark | TextMark | SignMark;
export type Tool = 'text' | 'highlight' | 'draw';

export const INK = '#1f4fbf';
export const HIGHLIGHT = '#ffe27a';
// Drawing width as a fraction of the page width.
export const INK_WIDTH = 0.005;
export const SIGN_WIDTH = 0.012;

export const newId = () => Math.random().toString(36).slice(2, 10);
