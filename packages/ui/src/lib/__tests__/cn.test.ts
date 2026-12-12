import { expect, it } from 'vitest';
import { cn } from '../utils';

it.each([
  ['an explicit line height survives a later font size', ['text-sm leading-none', 'text-xs'], 'leading-none text-xs'],
  ['a colour token', ['text-xs', 'text-muted-foreground'], 'text-xs text-muted-foreground'],
  ['a Mainframe code colour', ['text-sm', 'text-mf-code-cmt'], 'text-sm text-mf-code-cmt'],
  ['the foreground colour', ['text-base', 'text-foreground'], 'text-base text-foreground'],
])('keeps a font size beside: %s', (_name, inputs, merged) => {
  expect(cn(...inputs)).toBe(merged);
});
