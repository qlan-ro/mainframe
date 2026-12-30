import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'path';
import type { Plugin } from 'vite';

/**
 * Streamdown statically imports rehype-raw (with parse5), rehype-sanitize and
 * rehype-harden for its default `rehypePlugins`. Mainframe passes none (raw HTML
 * renders as text), so they never run; in a build they resolve to stubs, which
 * keeps about 50 KB gzip out of the entry chunk. Only imports made from inside
 * the streamdown package are stubbed: anything else importing them gets the real
 * module. `src/__tests__/streamdown-pin.test.ts` fails when Streamdown's version
 * changes, to re-verify this. Tests and the dev server use the real modules.
 */
const STREAMDOWN_UNUSED = new Set(['rehype-raw', 'rehype-sanitize', 'rehype-harden']);
const STREAMDOWN_STUB = resolve(import.meta.dirname, './build-stubs/streamdown-unused.js');
const streamdownImporter = /[\\/]node_modules[\\/]streamdown[\\/]/;

function stubStreamdownHtmlPlugins(): Plugin {
  return {
    name: 'mainframe:stub-streamdown-html-plugins',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !STREAMDOWN_UNUSED.has(source) || !streamdownImporter.test(importer)) return null;
      return STREAMDOWN_STUB;
    },
  };
}

/** The phone's page never opens the virtualized list (`transcriptScroller` starts as 'plain' there), so it ships without it. */
function leaveOutVirtualList(): Plugin {
  const list = resolve(import.meta.dirname, './src/features/chat/thread/VirtualMessages.tsx');
  return {
    name: 'mainframe:leave-out-virtual-list',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!source.endsWith('/VirtualMessages')) return null;
      const found = await this.resolve(source, importer, { skipSelf: true });
      return found?.id === list ? resolve(import.meta.dirname, './build-stubs/virtual-messages-unused.js') : found;
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  publicDir: mode === 'transcript-embed' ? false : undefined,
  base: './',
  // React Compiler (infer mode) memoizes every component and hook it can prove
  // safe; opt one out with a `'use no memo'` directive plus a one-line reason.
  plugins: [
    stubStreamdownHtmlPlugins(),
    mode === 'transcript-embed' && leaveOutVirtualList(),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  resolve: {
    alias: { '@': resolve(import.meta.dirname, './src') },
  },
  // Prevent vite from obscuring rust errors
  clearScreen: false,
  server: {
    // Honour VITE_PORT from the launch/run config; default to 5174 so Tauri's
    // fixed devUrl still matches when it's unset (e.g. `tauri dev`).
    port: Number(process.env.VITE_PORT) || 5174,
    // Tauri expects a fixed port; fail if it's not available
    strictPort: true,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**'],
    },
  },
  // Env variables starting with the item of `envPrefix` will be exposed in tauri's source code through `import.meta.env`.
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    target: 'es2020',
    ...(mode === 'transcript-embed' && {
      outDir: 'dist/transcript-embed',
      rolldownOptions: { input: resolve(import.meta.dirname, 'transcript.html') },
    }),
    // The approval window's page shares no chunk with the app, so it loads only what it shows.
    ...(mode === 'approval' && {
      emptyOutDir: false,
      rolldownOptions: { input: resolve(import.meta.dirname, 'approval.html') },
    }),
    // Don't minify for debug builds
    minify: !process.env.TAURI_ENV_DEBUG ? ('oxc' as const) : false,
    // Produce sourcemaps for debug builds
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
}));
