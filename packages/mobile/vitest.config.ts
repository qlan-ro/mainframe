import { defineConfig, type Plugin } from 'vitest/config';
import path from 'node:path';
import { transformSync } from '@babel/core';

/**
 * react-native-markdown-display ships raw JSX in its `.js` entry with no compiled
 * dist — Metro transforms it at runtime, and Vite's oxc pass does not treat `.js`
 * as JSX-capable. Run Babel over just that package first, so oxc receives plain JS.
 */
function rnMarkdownJsxCompatPlugin(): Plugin {
  return {
    name: 'rn-markdown-display-jsx-compat',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('react-native-markdown-display') || !id.endsWith('.js')) return null;
      const result = transformSync(code, {
        filename: id,
        presets: [require.resolve('@babel/preset-react')],
        sourceMaps: true,
        babelrc: false,
        configFile: false,
      });
      if (!result?.code) return null;
      return { code: result.code, map: result.map };
    },
  };
}

export default defineConfig({
  plugins: [rnMarkdownJsxCompatPlugin()],
  test: {
    globals: true,
    env: { NODE_ENV: 'development' },
    exclude: ['node_modules/**', 'android/**', 'ios/**'],
    // Browser-dependent .test.ts files opt into jsdom with a file pragma.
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
      'react-native': path.resolve(__dirname, 'vitest.rn-mock.tsx'),
      '@gorhom/bottom-sheet': path.resolve(__dirname, 'vitest.gorhom-mock.tsx'),
      'lucide-react-native': path.resolve(__dirname, 'vitest.lucide-mock.tsx'),
      'react-native-svg': path.resolve(__dirname, 'vitest.svg-mock.tsx'),
      'react-native-fit-image': path.resolve(__dirname, 'vitest.fit-image-mock.tsx'),
      nativewind: path.resolve(__dirname, 'vitest.nativewind-mock.ts'),
      react: path.resolve(__dirname, 'node_modules/react'),
      'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
    },
  },
});
