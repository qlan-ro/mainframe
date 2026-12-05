import { describe, expect, it } from 'vitest';
import { cn } from '../utils';

describe('cn', () => {
  it('keeps explicit line height when a later font size wins', () => {
    expect(cn('text-sm leading-none', 'text-xs')).toBe('leading-none text-xs');
  });

  it('keeps a font-size alongside a text-color', () => {
    expect(cn('text-xs', 'text-muted-foreground')).toBe('text-xs text-muted-foreground');
    expect(cn('text-sm', 'text-mf-code-cmt')).toBe('text-sm text-mf-code-cmt');
    expect(cn('text-base', 'text-foreground')).toBe('text-base text-foreground');
  });

  it('still collapses two competing font-sizes (last wins)', () => {
    expect(cn('text-xs', 'text-sm')).toBe('text-sm');
    expect(cn('text-sm text-base')).toBe('text-base');
  });

  it('still collapses two competing text-colors (last wins)', () => {
    expect(cn('text-foreground', 'text-muted-foreground')).toBe('text-muted-foreground');
  });
});
