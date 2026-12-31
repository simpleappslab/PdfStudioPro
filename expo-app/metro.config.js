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
config.resolver.resolveRequest = (context, name, platform) =>
  name === 'tslib' ? {type: 'sourceFile', filePath: helpers} : context.resolveRequest(context, name, platform);

module.exports = config;
