import type { AdapterModel } from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { shortModelName } from '../model-name';

it.each([
  ['claude-haiku-4-5-20251001', 'Haiku 4.5'],
  ['claude-sonnet-5', 'Sonnet 5'],
  ['opus', 'Opus'],
  ['gpt-5.2-codex', 'gpt-5.2-codex'],
])('names %s without its number', (id, name) => {
  expect(shortModelName(id, [])).toBe(name);
});

it('takes the provider’s own name when it lists the model', () => {
  const models = [{ id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex' }] as AdapterModel[];
  expect(shortModelName('gpt-5.2-codex', models)).toBe('GPT-5.2 Codex');
});
