import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
import { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import path from 'node:path';

export default defineConfig({
  // Same compiler as the Expo build (app.json reactCompiler) on app code; test harnesses stay uncompiled.
  plugins: [
    babel({
      presets: [reactCompilerPreset()],
      exclude: [/[\\/]node_modules[\\/]/, /[\\/]__tests__[\\/]/, /\.test\.tsx?$/, /[\\/]vitest\.[^\\/]+$/],
    }),
  ],
  test: {
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
    globals: true,
    env: { NODE_ENV: 'development' },
    exclude: ['node_modules/**', 'android/**', 'ios/**'],
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['**/*.test.tsx'],
          setupFiles: [path.resolve(__dirname, 'vitest.setup.ts')],
        },
      },
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['**/*.test.ts'],
        },
      },
    ],
  },
  resolve: {
    alias: {
      // The source, not the build, so `vitest --changed` finds the tests a changed type affects.
      '@qlan-ro/mainframe-types': path.resolve(__dirname, '../types/src/index.ts'),
      'react-native': path.resolve(__dirname, 'vitest.rn-mock.tsx'),
      '@gorhom/bottom-sheet': path.resolve(__dirname, 'vitest.gorhom-mock.tsx'),
      'lucide-react-native': path.resolve(__dirname, 'vitest.lucide-mock.tsx'),
      'react-native-svg': path.resolve(__dirname, 'vitest.svg-mock.tsx'),
      // First: the alias below also takes the package's subpaths.
      'react-native-gesture-handler/ReanimatedSwipeable': path.resolve(
        __dirname,
        'node_modules/react-native-gesture-handler/ReanimatedSwipeable',
      ),
      'react-native-gesture-handler': path.resolve(__dirname, 'vitest.gesture-mock.tsx'),
      'expo-crypto': path.resolve(__dirname, 'vitest.expo-crypto-mock.ts'),
      'expo-file-system': path.resolve(__dirname, 'vitest.file-system-mock.ts'),
      'expo-secure-store': path.resolve(__dirname, 'vitest.secure-store-mock.ts'),
      '@react-native-async-storage/async-storage': path.resolve(__dirname, 'vitest.async-storage-mock.ts'),
      uniwind: path.resolve(__dirname, 'vitest.uniwind-mock.ts'),
      react: path.resolve(__dirname, 'node_modules/react'),
      'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
    },
  },
});
