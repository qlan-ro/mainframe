const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');

const providers = {
  '@dr.pogodin/react-native-fs': 'ReactNativeFs',
  '@dr.pogodin/react-native-static-server': 'ReactNativeStaticServer',
};

module.exports = function withTranscriptIosModules(config) {
  return withDangerousMod(config, ['ios', async (result) => {
    // React Native 0.83 requires these TurboModule providers in its generated registry.
    await Promise.all(Object.entries(providers).map(async ([dependency, provider]) => {
      const file = require.resolve(dependency + '/package.json', { paths: [result.modRequest.projectRoot] });
      const pkg = JSON.parse(await fs.readFile(file, 'utf8'));
      pkg.codegenConfig.ios ??= {};
      pkg.codegenConfig.ios.modulesProvider = { ...pkg.codegenConfig.ios.modulesProvider, [provider]: provider };
      await fs.writeFile(file, JSON.stringify(pkg, null, 2) + '\n');
    }));
    return result;
  }]);
};
