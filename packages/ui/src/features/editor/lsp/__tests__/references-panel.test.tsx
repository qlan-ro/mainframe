import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LspLocation } from '@/lib/lsp';
import { onSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';
import { ReferencesPanel } from '../references-panel';

const at = (path: string, line: number, character = 0): LspLocation => ({
  uri: `file://${path}`,
  range: { start: { line, character }, end: { line, character: character + 5 } },
});

describe('ReferencesPanel', () => {
  it('lists every location with 1-based lines, opens the clicked one at its position and closes', async () => {
    const user = userEvent.setup();
    const captured: SurfaceIntent[] = [];
    const unsub = onSurfaceIntent((i) => captured.push(i));
    const onClose = vi.fn();
    render(<ReferencesPanel locations={[at('/src/auth.ts', 4, 7), at('/src/utils.ts', 12)]} onClose={onClose} />);

    expect(screen.getByText('auth.ts')).toBeTruthy();
    expect(screen.getByText('utils.ts')).toBeTruthy();
    expect(screen.getByText(':5')).toBeTruthy();
    expect(screen.getByText(':13')).toBeTruthy();

    await user.click(screen.getByTestId('editor-references-row-/src/auth.ts:4'));
    expect(captured).toEqual([{ type: 'open-file', path: '/src/auth.ts', line: 4, character: 7 }]);
    unsub();

    await user.click(screen.getByTestId('editor-references-panel-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
