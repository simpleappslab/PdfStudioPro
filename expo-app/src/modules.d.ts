declare module '@core/*';
declare module '*.gz' { const asset: number; export default asset; }
declare module '*.wasm' { const asset: number; export default asset; }
declare module 'tesseract.js-core/*' { const create: (options: object) => Promise<any>; export default create; }
declare module 'pdfjs-dist/legacy/build/*';
declare module 'regenerator-runtime/runtime';
declare module 'qpdf-core' {
  type Core = {FS: {writeFile: (path: string, data: Uint8Array) => void; readFile: (path: string) => Uint8Array}; callMain: (args: string[]) => number};
  const create: (options: {wasmBinary: Uint8Array; noInitialRun: boolean; print: (line: string) => void; printErr: (line: string) => void}) => Promise<Core>;
  export default create;
}
