import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { ChevronDown: Icon, ChevronRight: Icon, ListChecks: Icon };
});

vi.mock('../../ui/group', () => ({ Divider: () => React.createElement('hr') }));

import { TaskDisclosureRow } from '../TaskDisclosureRow';

describe('TaskDisclosureRow', () => {
  it('labels the delegated tasks and toggles on press', () => {
    const onToggle = vi.fn();
    const { getByTestId } = render(
      <TaskDisclosureRow parentId="p1" count={3} running={1} expanded={false} depth={0} onToggle={onToggle} />,
    );
    const row = getByTestId('session-tasks-toggle-p1');

    expect(row.textContent).toBe('3 delegated tasks · 1 running');
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
