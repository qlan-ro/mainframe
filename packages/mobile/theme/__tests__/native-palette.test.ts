// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { expect, it } from 'vitest';
import { desktopPalette } from '../desktop-palette.generated';

const require = createRequire(import.meta.url);
const requireFromNativeWind = createRequire(require.resolve('nativewind/metro'));

it('compiles both app appearance palettes into NativeWind root variables', () => {
  const css = execFileSync(process.execPath, [require.resolve('tailwindcss/lib/cli.js'), '-i', 'global.css'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: { ...process.env, NATIVEWIND_OS: 'ios' },
    encoding: 'utf8',
  });
  const { cssToReactNativeRuntime } = requireFromNativeWind('react-native-css-interop/css-to-rn');
  const { flags, rootVariables, rules } = cssToReactNativeRuntime(css);

  expect(flags.darkMode).toBe('class dark');
  expect(rules['bg-mv-content']).toBeDefined();
  expect(rules['text-mv-text']).toBeDefined();
  for (const scheme of ['light', 'dark'] as const) {
    for (const name of ['content', 'text', 'hairline'] as const) {
      const color = desktopPalette[scheme][name];
      const token = '--mv-' + name;
      const [red, green, blue, alpha = 1] = color.startsWith('#')
        ? [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16))
        : color.slice(5, -1).split(',').map(Number);
      expect(rootVariables[token]?.[scheme], `${scheme} ${token}`).toEqual([red, green, blue]);
      expect(rootVariables[token + '-a']?.[scheme], `${scheme} ${token}-a`).toBe(alpha);
    }
  }
}, 15_000);
