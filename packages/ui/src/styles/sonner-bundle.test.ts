// @vitest-environment node
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';
import { expect, it } from 'vitest';

it('bundles fixed toaster positioning in the entry stylesheet', async () => {
  const result = await build({
    configFile: false,
    plugins: [tailwindcss()],
    logLevel: 'silent',
    build: {
      write: false,
      cssMinify: false,
      rolldownOptions: {
        input: fileURLToPath(new URL('./app.css', import.meta.url)),
      },
    },
  });
  const css = (Array.isArray(result) ? result : [result])
    .flatMap((bundle) =>
      'output' in bundle
        ? bundle.output.flatMap((asset) =>
            asset.type === 'asset' && asset.fileName.endsWith('.css') ? String(asset.source) : [],
          )
        : [],
    )
    .join('\n');

  expect(css).toMatch(/\[data-sonner-toaster\]\s*\{[^}]*position:\s*fixed/);
  expect(css).toMatch(/\[data-sonner-toaster\]\[data-y-position=["']?top["']?\]\s*\{[^}]*top:\s*var\(--offset-top\)/);
  expect(css).toMatch(/\[data-sonner-toaster\]\[data-x-position=["']?center["']?\]\s*\{[^}]*left:\s*50%/);
});
