import { View } from 'react-native';

/**
 * react-native-markdown-display renders images via this package. Its compiled
 * `require('react-native')` bypasses Vite's alias (Node loads it natively as
 * plain CJS), which pulls in the real Flow-typed `react-native` package and
 * crashes the transform. The markdown suite never asserts on image rendering,
 * so a plain passthrough keeps the import graph on our mocked `react-native`.
 */
export default View;
