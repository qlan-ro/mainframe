const { withPodfile } = require('expo/config-plugins');

const MARKER = '# with-pod-min-ios';
const HOOK = 'post_install do |installer|\n';

function raisePodMinimum(podfile, minimum) {
  if (podfile.includes(MARKER)) return podfile;
  if (!podfile.includes(HOOK)) throw new Error('with-pod-min-ios: Podfile post_install hook not found');
  const snippet = [
    `    ${MARKER}: Xcode 27 rejects pod deployment targets below the app minimum`,
    '    installer.pods_project.targets.each do |target|',
    '      target.build_configurations.each do |build|',
    `        build.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${minimum}' if build.build_settings['IPHONEOS_DEPLOYMENT_TARGET'].to_f < ${minimum}`,
    '      end',
    '    end',
    '',
  ].join('\n');
  return podfile.replace(HOOK, HOOK + snippet);
}

function withPodMinIos(config, { minimum }) {
  return withPodfile(config, (mod) => {
    mod.modResults.contents = raisePodMinimum(mod.modResults.contents, minimum);
    return mod;
  });
}

module.exports = withPodMinIos;
module.exports.raisePodMinimum = raisePodMinimum;
