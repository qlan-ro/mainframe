const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const { existsSync } = require('fs');
const path = require('path');

require('./scripts/generate-theme.cjs').generateTheme();

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');
const monorepoRoot = existsSync(path.join(workspaceRoot, 'pnpm-workspace.yaml'))
  ? workspaceRoot
  : projectRoot;

const config = getDefaultConfig(projectRoot);
config.resolver.assetExts.push('zip');
config.watchFolders = [monorepoRoot];

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

config.resolver.disableHierarchicalLookup = false;

module.exports = withNativeWind(config, { input: './global.css' });
