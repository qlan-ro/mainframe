import { describe, expect, it } from 'vitest';
import { MV_ADAPTERS, MV_DARK, MV_LIGHT, MV_SERVER_TINTS, serverTint } from '../tokens';

describe('MV_LIGHT', () => {
  it.each([
    ['accent', '#0a84ff'],
    ['windowBg', '#e9e7e2'],
    ['content', '#ffffff'],
    ['text', '#1c1c1e'],
    ['text3', '#92918d'],
    ['termGreen', '#30d158'],
    ['red', '#dc3545'],
    ['umInk', '#1b1e26'],
  ] as const)('%s matches the artboard value', (key, value) => {
    expect(MV_LIGHT[key]).toBe(value);
  });
});

describe('MV_DARK', () => {
  it.each([
    ['accent', '#0a84ff'],
    ['windowBg', '#1b1c25'],
    ['content', '#262835'],
    ['text', '#f2f2f8'],
    ['text3', '#7d8099'],
    ['termGreen', '#5af78e'],
    ['red', '#ff6272'],
    ['umInk', '#ebeefb'],
  ] as const)('%s matches the artboard value', (key, value) => {
    expect(MV_DARK[key]).toBe(value);
  });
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
