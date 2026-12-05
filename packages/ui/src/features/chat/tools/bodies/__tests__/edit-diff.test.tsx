import { render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { describe, expect, it } from 'vitest';
import type { ToolPart, ToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { ToolBody } from '../ToolBody';

const part = (toolName: string, args: object, result?: unknown) =>
  ({
    type: 'tool-call',
    toolCallId: 'call',
    toolName,
    args,
    argsText: '',
    result,
    status: { type: 'complete' },
  }) as unknown as ToolPart;
const show = (value: ToolPart, status: ToolStatus = 'success') =>
  render(
    <TooltipProvider>
      <ToolBody part={value} status={status} />
    </TooltipProvider>,
  );

describe('Completed edits', () => {
  it('renders a Codex patch with a terminal newline in its final hunk', () => {
    show(
      part(
        'Edit',
        { file_path: '/workspace/demo/src/config.ts', old_string: '', new_string: '' },
        {
          content: 'OK',
          structuredPatch: [
            { oldStart: 4, oldLines: 1, newStart: 4, newLines: 1, lines: ['-timeout = 5', '+timeout = 10', ''] },
          ],
        },
      ),
    );
    expect(screen.getByTestId('chat-edit-diff')).toHaveTextContent('Added: timeout = 10');
    expect(screen.queryByText('OK')).toBeNull();
  });

  it('shows a short note for a successful edit with only an acknowledgement', () => {
    show(part('Edit', { file_path: 'src/config.ts' }, 'OK'));
    expect(screen.getByText('Diff unavailable')).toBeVisible();
    expect(screen.queryByText('OK')).toBeNull();
  });
});
