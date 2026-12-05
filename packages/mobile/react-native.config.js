const transcriptEmbedEnabled = process.env.EXPO_PUBLIC_TRANSCRIPT_EMBED === '1';

module.exports = {
  dependencies: transcriptEmbedEnabled ? {} : {
    '@dr.pogodin/react-native-fs': { platforms: { android: null, ios: null } },
    '@dr.pogodin/react-native-static-server': { platforms: { android: null, ios: null } },
  },
};
