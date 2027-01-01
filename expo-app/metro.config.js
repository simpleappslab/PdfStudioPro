const path = require('path');
const {getDefaultConfig} = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The PDF code in ../ui is shared with the website, so files edited here stay editable there.
config.watchFolders = [path.resolve(__dirname, '../ui')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
// OCR language data and the Hindi font ship inside the app, so reading a scan works offline.
config.resolver.assetExts.push('gz', 'wasm');

// pdf-lib's helper package picks a wrapper that Metro reads as empty. This is the same code without it.
const helpers = require.resolve('tslib/tslib.es6.js');
// The password engine's package lists only its ready-made worker. The app runs the core itself, in its own web view.
const qpdf = path.resolve(__dirname, 'node_modules/@wasm-zoo/qpdf/qpdf-core');
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === 'tslib') return {type: 'sourceFile', filePath: helpers};
  if (name === 'qpdf-core') return {type: 'sourceFile', filePath: qpdf + '.js'};
  // Its Node branch is never taken in a web view.
  if (/^node:/.test(name) && context.originModulePath.startsWith(qpdf)) return {type: 'empty'};
  return context.resolveRequest(context, name, platform);
};

module.exports = config;
