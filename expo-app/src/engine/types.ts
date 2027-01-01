export type Point = [number, number];
export type Quad = [number, number, number, number];

/** An object placed on a page. The shape is defined by ui/annot-core.mjs and shared with the website. */
export type PageObject = {
  id: string;
  kind: 'highlight' | 'ink' | 'text' | 'underline' | 'strike' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'note';
  color: string;
  x?: number; y?: number; w?: number; h?: number; r?: number;
  width?: number;
  paths?: Point[][]; vw?: number; vh?: number;
  quads?: Quad[];
  text?: string; size?: number; font?: string;
  opacity?: number; fill?: string;
  fromRight?: boolean; fromBottom?: boolean;
};

export type PageInfo = {w: number; h: number; r: number};
export type DocInfo = {pages: PageInfo[]; locked: boolean};
export type TextLine = {text: string; quad: Quad};
export type Field = {name: string; label: string; kind: 'text' | 'check' | 'choice'; value: string; options?: string[]; multiline?: boolean};
export type Corner = {x: number; y: number};
export type ScanFilter = 'auto' | 'bw' | 'original';
export type PlanItem = {source: number; page: number; turn: number};
/** A recognised word. The box holds left, top, right and bottom as shares of the page. */
export type Word = {text: string; box: Quad; line: number};
export type OcrPage = {page: number; words: Word[]};
export type OcrLanguage = 'eng' | 'hin' | 'eng+hin';

/** What the PDF engine can do. Files are named by id; the app reads and writes them. */
export type Ops = {
  sample(a: {out: string}): number;
  info(a: {id: string}): DocInfo;
  render(a: {id: string; page: number; width: number; out: string; base?: boolean}): {width: number; height: number};
  lines(a: {id: string; page: number}): TextLine[];
  objects(a: {id: string}): PageObject[][];
  setObjects(a: {id: string; page: number; objects: PageObject[]}): PageObject[];
  copy(a: {id: string; out: string}): number;
  /** Lets go of every open file but the last, to give memory back. */
  rest(a: {}): number;
  /** Writes the file without its password, and says what that password allows. */
  unlock(a: {id: string; password: string; out: string}): 'all' | 'read' | 'none';
  lock(a: {id: string; password: string; out: string}): number;
  /** Boxes are in points of the shown page. */
  redact(a: {id: string; boxes: {page: number; box: Quad}[]; out: string}): number;
  plan(a: {sources: string[]; plan: PlanItem[]; out: string; copy?: boolean}): number;
  photos(a: {images: string[]; out: string}): number;
  stamp(a: {id: string; text: string; color: string; out: string}): number;
  numbers(a: {id: string; position: string; out: string}): number;
  fields(a: {id: string}): Field[];
  fill(a: {id: string; values: Record<string, string>; out: string}): number;
  docx(a: {id: string; out: string; title: string}): number;
  compress(a: {id: string; out: string}): number;
  sign(a: {id: string; objects: {page: number; object: PageObject}[]; out: string}): number;
  signPlaces(a: {id: string}): {page: number; quad: Quad}[];
  text(a: {id: string}): string[];
  unread(a: {id: string}): boolean[];
  textLayer(a: {id: string; pages: OcrPage[]; out: string}): number;
  findPage(a: {id: string}): {width: number; height: number; corners: Corner[] | null};
  flattenPhoto(a: {id: string; corners: Corner[]; filter: ScanFilter; maxSide: number; out: string}): {width: number; height: number};
};
export type OcrOps = {
  read(a: {image: string; language: OcrLanguage}): Word[];
};

export type AssetName = 'eng' | 'hin' | 'hindi-font' | 'qpdf.wasm' | 'jbig2.wasm' | 'openjpeg.wasm' | 'qcms_bg.wasm';
export type HostProps = {
  /** Goes up by one whenever a job is waiting. */
  tick: number;
  take: () => Promise<{key: number; op: string; args: string} | null>;
  finish: (key: number, result: string | null, error: string | null) => Promise<void>;
  readFile: (id: string) => Promise<string>;
  writeFile: (id: string, base64: string) => Promise<void>;
  readAsset: (name: AssetName) => Promise<string>;
  dom?: import('expo/dom').DOMProps;
};
