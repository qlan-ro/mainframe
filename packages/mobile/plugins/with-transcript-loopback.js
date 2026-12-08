/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads config plugins through CommonJS. */
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = function withTranscriptLoopback(config) {
  config = withAndroidManifest(config, (result) => {
    const app = result.modResults.manifest.application[0].$;
    app['android:networkSecurityConfig'] = '@xml/transcript_network_security';
    return result;
  });

  return withDangerousMod(config, [
    'android',
    async (result) => {
      const directory = path.join(result.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      await fs.mkdir(directory, { recursive: true });
      const lan = process.env.TRANSCRIPT_ANDROID_LAB_HTTP === '1';
      await fs.writeFile(
        path.join(directory, 'transcript_network_security.xml'),
        `<network-security-config>
  <base-config cleartextTrafficPermitted="${lan}" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`,
      );
      for (const variant of ['debug', 'debugOptimized']) {
        const debugDirectory = path.join(result.modRequest.platformProjectRoot, 'app/src', variant, 'res/xml');
        await fs.mkdir(debugDirectory, { recursive: true });
        await fs.writeFile(
          path.join(debugDirectory, 'transcript_network_security.xml'),
          `<network-security-config>
  <base-config cleartextTrafficPermitted="true" />
</network-security-config>
`,
        );
      }
      return result;
    },
  ]);
};
