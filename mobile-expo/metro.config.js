const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// pdf-lib needs tslib 1.x, whose CommonJS build breaks the web bundle.
// Point tslib at its ES-module build so named imports resolve.
const tslibEsm = path.join(__dirname, 'node_modules', 'tslib', 'tslib.es6.js');
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'tslib') {
    return { type: 'sourceFile', filePath: tslibEsm };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
