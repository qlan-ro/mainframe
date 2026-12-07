// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MV_ADAPTERS, MV_SERVER_TINTS, serverTint } from '../tokens';

it('keeps mobile colour usage and generated palettes tied to desktop CSS', () => {
  const script = fileURLToPath(new URL('../../scripts/check-tokens.mjs', import.meta.url));
  expect(() => execFileSync(process.execPath, [script])).not.toThrow();
});

it('rejects raw colours in expressions, later properties and utility classes', () => {
  const script = new URL('../../scripts/check-tokens.mjs', import.meta.url);
  execFileSync(process.execPath, [
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    import { hasRawColour } from ${JSON.stringify(script.href)};
    for (const sample of [
      "rgba(" + "$" + "{0},0,0,.5)",
      "on ? token : 'white'",
      "const color = 'rebeccapurple'",
      "color: 'transparent', borderColor: 'red'",
      "placeholder-white", "divide-zinc-500", "outline-black",
      "caret-red-500", "decoration-white", "ring-offset-black",
    ]) {
      assert.equal(hasRawColour(sample, 'components/chat/tools/shared.tsx'), true, sample);
    }
    assert.equal(hasRawColour("tone === 'red'", 'components/chat/tools/shared.tsx'), false);
  `,
  ]);
});

describe('MV_ADAPTERS', () => {
  it('has the four adapter tints', () => {
    expect(MV_ADAPTERS.claude.c).toBe('#d97757');
    expect(MV_ADAPTERS.codex.c).toBe('#0e9888');
    expect(MV_ADAPTERS.gemini.c).toBe('#3574f0');
    expect(MV_ADAPTERS.opencode.c).toBe('#a855f7');
  });
});

describe('serverTint', () => {
  it('deterministically maps an id into MV_SERVER_TINTS', () => {
    expect(MV_SERVER_TINTS).toContain(serverTint('my-server'));
    expect(serverTint('my-server')).toBe(serverTint('my-server'));
  });
});

describe('tailwind.config', () => {
  it('parses and exposes the mv color namespace', async () => {
    const { default: config } = await import('../../tailwind.config');
    const colors = (config.theme?.extend as { colors?: Record<string, unknown> })?.colors;
    expect(colors).toBeDefined();
    const mv = colors?.mv as Record<string, unknown>;
    expect(mv).toBeDefined();
    for (const key of ['accent', 'window-bg', 'content', 'text', 'border', 'hairline']) {
      expect(mv[key]).toBeDefined();
    }
  });
});
