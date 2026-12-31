import {Asset} from 'expo-asset';
import {File} from 'expo-file-system';
import {useState} from 'react';
import {View} from 'react-native';

import {readBase64, writeBase64} from '@/lib/disk';
import {createStore} from '@/lib/store';

import {toBase64} from './bytes';
import {Channel} from './channel';
import OcrHost from './ocr-host';
import PdfHost from './pdf-host';
import type {AssetName, OcrOps, Ops} from './types';

export const pdf = new Channel<Ops>();
const reader = new Channel<OcrOps>();
const readerNeeded = createStore(false);
export const ocr: typeof reader.run = (...args) => {
  readerNeeded.set(true);
  return reader.run(...args);
};

const modules: Record<AssetName, () => number> = {
  eng: () => require('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
  hin: () => require('@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz'),
  'hindi-font': () => require('@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf'),
  'qpdf.wasm': () => require('@wasm-zoo/qpdf/qpdf-core.wasm'),
  'jbig2.wasm': () => require('pdfjs-dist/wasm/jbig2.wasm'),
  'openjpeg.wasm': () => require('pdfjs-dist/wasm/openjpeg.wasm'),
  'qcms_bg.wasm': () => require('pdfjs-dist/wasm/qcms_bg.wasm'),
};
async function readAsset(name: AssetName) {
  const asset = Asset.fromModule(modules[name]());
  if (process.env.EXPO_OS === 'web') return toBase64(new Uint8Array(await (await fetch(asset.uri)).arrayBuffer()));
  await asset.downloadAsync();
  return new File(asset.localUri!).base64();
}

// The web view must be on screen for the phone to keep it running, so it is one clear pixel.
const hidden = {position: 'absolute', width: 1, height: 1, left: 0, top: 0, opacity: 0.01, overflow: 'hidden'} as const;

function Host({channel, View: Component}: {channel: Channel<any>; View: typeof PdfHost}) {
  const tick = channel.tick.useValue();
  const [life, setLife] = useState(0);
  const revive = () => { channel.restart(); setLife(now => now + 1); };
  return <Component key={life} tick={tick} take={channel.take} finish={channel.finish} readFile={readBase64} writeFile={writeBase64} readAsset={readAsset}
    dom={{style: {width: 1, height: 1}, scrollEnabled: false, onContentProcessDidTerminate: revive, onRenderProcessGone: revive}} />;
}

export function EngineHosts() {
  const reading = readerNeeded.useValue();
  return (
    <View style={hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Host channel={pdf} View={PdfHost} />
      {reading && <Host channel={reader} View={OcrHost} />}
    </View>
  );
}
