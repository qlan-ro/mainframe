import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversationExportButton } from '../ConversationExportButton';
import { mfToast } from '@/lib/toast';

vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ConversationExportButton', () => {
  it('reports a failed export through mfToast, which keeps errors on screen', async () => {
    render(
      <ConversationExportButton
        label="Export"
        testId="export"
        name="chat"
        load={() => Promise.reject(new Error('gone'))}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('export'));
    });
    expect(mfToast.error).toHaveBeenCalledExactlyOnceWith('Could not export the transcript');
    expect(screen.getByTestId('export')).toBeEnabled();
  });
});
