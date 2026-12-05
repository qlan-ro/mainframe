module.exports = ({ config }) => {
  const lab = process.env.TRANSCRIPT_LAB === '1';
  if (!lab && (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1' ||
    process.env.TRANSCRIPT_ANDROID_LAB_HTTP === '1')) {
    throw new Error('Transcript diagnostics and LAN HTTP require TRANSCRIPT_LAB=1');
  }
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_EMBED === '1') {
    config = {
      ...config,
      plugins: [...(config.plugins ?? []), './plugins/with-transcript-loopback', './plugins/with-transcript-ios-modules'],
    };
  }
  if (lab) {
    const identifier = 'ro.qlan.mainframe.transcriptlab';
    return {
      ...config,
      name: 'Mainframe Transcript Lab',
      scheme: 'mainframe-transcript-lab',
      ios: { ...config.ios, bundleIdentifier: identifier, entitlements: {} },
      android: { ...config.android, package: identifier },
      plugins: config.plugins.filter((plugin) => plugin[0] !== 'expo-notifications'),
    };
  }
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_BENCH !== '1') return config;
  return {
    ...config,
    name: 'Mainframe Transcript Bench',
    scheme: 'mainframe-transcript-bench',
    ios: {
      ...config.ios,
      bundleIdentifier: 'ro.qlan.mainframe.transcriptbench',
      entitlements: {},
    },
  };
};
