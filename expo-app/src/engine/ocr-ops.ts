// Reads the words in a picture on the phone itself, with Tesseract. Nothing is uploaded.
import {gunzipSync} from 'fflate';
import createCore from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js';

import {fromBase64} from './bytes';
import type {HostProps, OcrLanguage, OcrOps, Word} from './types';
import {wordsFromTsv} from './words';

const LSTM_ONLY = 1;

export function createOcr({readFile, readAsset}: Pick<HostProps, 'readFile' | 'readAsset'>) {
  let core: Promise<any> | null = null;
  let ready: {language: OcrLanguage; api: any} | null = null;
  const loaded = new Set<string>();

  const engine = async (language: OcrLanguage) => {
    const module = await (core ??= createCore({}));
    if (ready?.language === language) return {module, api: ready.api};
    for (const part of language.split('+') as ('eng' | 'hin')[]) {
      if (loaded.has(part)) continue;
      module.FS.writeFile(part + '.traineddata', gunzipSync(fromBase64(await readAsset(part))));
      loaded.add(part);
    }
    ready?.api.End();
    ready = null;
    const api = new module.TessBaseAPI();
    if (api.Init(null, language, LSTM_ONLY) === -1) throw Error('The text reader could not start. Close the app and try again.');
    ready = {language, api};
    return {module, api};
  };

  return {
    async read({image, language}: Parameters<OcrOps['read']>[0]): Promise<Word[]> {
      const {module, api} = await engine(language);
      module.FS.writeFile('/input', fromBase64(await readFile(image)));
      if (api.SetImageFile(1, 0) === 1) throw Error('This page could not be read.');
      api.Recognize(null);
      const words = wordsFromTsv(api.GetTSVText(0));
      api.Clear();
      return words;
    },
  };
}
