/* eslint-disable @typescript-eslint/no-require-imports -- Metro loads this config as CommonJS. */
const { getDefaultConfig } = require('expo/metro-config');
const { withUniwindConfig } = require('uniwind/metro');

require('./scripts/generate-theme.cjs').generateTheme();

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('zip');

module.exports = withUniwindConfig(config, { cssEntryFile: './global.css' });
