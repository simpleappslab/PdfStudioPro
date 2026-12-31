declare module '@core/*';
declare module '*.gz' { const asset: number; export default asset; }
declare module '*.wasm' { const asset: number; export default asset; }
declare module 'tesseract.js-core/*' { const create: (options: object) => Promise<any>; export default create; }
declare module 'pdfjs-dist/legacy/build/*';
declare module 'regenerator-runtime/runtime';
