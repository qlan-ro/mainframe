import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';
import type { ControlRequest, PermissionOption } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { ShieldAlert: Icon, ChevronDown: Icon, ChevronUp: Icon };
});
vi.mock('expo-haptics', () => ({
  impactAsync: vi.fn(),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));

import { PermissionCard } from '../PermissionCard';
import { useAdaptersStore } from '../../../store/adapters';

const baseRequest: ControlRequest = {
  requestId: 'req-1',
  toolName: 'Bash',
  toolUseId: 'tool-1',
  input: { command: 'rm -rf tmp' },
  suggestions: [],
};

describe('PermissionCard lede', () => {
  beforeEach(() => {
    useAdaptersStore.setState({ adapters: [] });
  });

  it('names the adapter (from the adapters store) and the mono project dir', () => {
    useAdaptersStore.setState({ adapters: [{ id: 'claude', name: 'Claude', available: true }] });
    const { getByTestId } = render(
      <PermissionCard request={baseRequest} onRespond={vi.fn()} adapterId="claude" projectDir="mainframe" />,
    );
    expect(getByTestId('permission-card-lede').textContent).toBe('Claude wants to run a command in mainframe');
  });

  it('falls back to the known adapter display name when the store is empty', () => {
    const { getByTestId } = render(
      <PermissionCard request={baseRequest} onRespond={vi.fn()} adapterId="codex" projectDir="mainframe" />,
    );
    expect(getByTestId('permission-card-lede').textContent).toBe('Codex wants to run a command in mainframe');
  });

  it('falls back to "Agent" when the adapter is unknown', () => {
    const { getByTestId } = render(<PermissionCard request={baseRequest} onRespond={vi.fn()} projectDir="mainframe" />);
    expect(getByTestId('permission-card-lede').textContent).toBe('Agent wants to run a command in mainframe');
  });
});

describe('PermissionCard', () => {
  it('calls onRespond with deny and no extra args when Deny is pressed', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<PermissionCard request={baseRequest} onRespond={onRespond} />);

    fireEvent.click(getByTestId('permission-card-deny'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith('deny', undefined);
  });

  it('calls onRespond with allow and no extra args when Allow is pressed', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<PermissionCard request={baseRequest} onRespond={onRespond} />);

    fireEvent.click(getByTestId('permission-card-allow'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith('allow', undefined);
  });

  it('does not render an Always button when the request has no suggestions', () => {
    const { queryByTestId } = render(<PermissionCard request={baseRequest} onRespond={vi.fn()} />);

    expect(queryByTestId('permission-card-always')).toBeNull();
  });

  it('calls onRespond with allow and the request suggestions when Always is pressed', () => {
    const onRespond = vi.fn();
    const suggestions = [
      { toolName: 'Bash', rule: { toolName: 'Bash', ruleContent: 'rm *' } },
    ] as unknown as ControlRequest['suggestions'];
    const request: ControlRequest = { ...baseRequest, suggestions };

    const { getByTestId } = render(<PermissionCard request={request} onRespond={onRespond} />);
    fireEvent.click(getByTestId('permission-card-always'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith('allow', suggestions);
  });

  it('toggles input details visibility when Show details is pressed', () => {
    const request: ControlRequest = { ...baseRequest, input: { command: 'ls', flag: true } };
    const { getByTestId, getByText, queryByText } = render(<PermissionCard request={request} onRespond={vi.fn()} />);

    expect(queryByText('flag: true')).toBeNull();

    fireEvent.click(getByTestId('permission-card-toggle-details'));
    expect(getByText('flag: true')).toBeTruthy();

    fireEvent.click(getByTestId('permission-card-toggle-details'));
    expect(queryByText('flag: true')).toBeNull();
  });
});

describe('PermissionCard offered options', () => {
  const options: PermissionOption[] = [
    { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
    { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
    { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
  ];

  it('renders one button per offered option, in wire order, with the kind testIDs and labels', () => {
    // No `input`, so the details toggle (also a `permission-card-*` button) stays out of the query.
    const { container } = render(
      <PermissionCard
        request={{ ...baseRequest, input: {} }}
        onRespond={vi.fn()}
        options={options}
        onSelectOption={vi.fn()}
      />,
    );

    const buttons = Array.from(container.querySelectorAll('button[data-testid^="permission-card-"]'));
    expect(buttons.map((b) => b.getAttribute('data-testid'))).toEqual([
      'permission-card-allow',
      'permission-card-always',
      'permission-card-deny',
    ]);
    expect(buttons.map((b) => b.textContent)).toEqual(['Allow once', 'Always allow', 'Reject']);
  });

  it('calls onSelectOption with the tapped option', () => {
    const onSelectOption = vi.fn();
    const onRespond = vi.fn();
    const { getByTestId } = render(
      <PermissionCard request={baseRequest} onRespond={onRespond} options={options} onSelectOption={onSelectOption} />,
    );

    fireEvent.click(getByTestId('permission-card-always'));

    expect(onSelectOption).toHaveBeenCalledTimes(1);
    expect(onSelectOption).toHaveBeenCalledWith({
      optionId: 'allow-always',
      name: 'Always allow',
      kind: 'allow_always',
    });
    expect(onRespond).not.toHaveBeenCalled();
  });

  it('gives an unknown kind an id-derived testID and the secondary styling', () => {
    const exotic: PermissionOption[] = [{ optionId: 'defer-to-owner', name: 'Ask the owner', kind: 'escalate' }];
    const { getByTestId, queryByTestId } = render(
      <PermissionCard request={baseRequest} onRespond={vi.fn()} options={exotic} onSelectOption={vi.fn()} />,
    );

    const button = getByTestId('permission-card-option-defer-to-owner');
    expect(button.querySelector('span')?.className).toContain('text-mv-text');
    expect(queryByTestId('permission-card-allow')).toBeNull();
    expect(queryByTestId('permission-card-deny')).toBeNull();
  });

  it('styles allow_once primary, allow_always tinted, and reject_once secondary', () => {
    const { getByTestId } = render(
      <PermissionCard request={baseRequest} onRespond={vi.fn()} options={options} onSelectOption={vi.fn()} />,
    );

    expect(getByTestId('permission-card-allow').querySelector('span')?.className).toContain('text-mv-on-accent');
    expect(getByTestId('permission-card-always').querySelector('span')?.className).toContain('text-mv-accent');
    expect(getByTestId('permission-card-deny').querySelector('span')?.className).toContain('text-mv-text');
  });

  it('keeps the legacy triad when the options list is empty', () => {
    const { getByTestId } = render(
      <PermissionCard
        request={{ ...baseRequest, suggestions: [] }}
        onRespond={vi.fn()}
        options={[]}
        onSelectOption={vi.fn()}
      />,
    );

    expect(getByTestId('permission-card-deny').textContent).toBe('Deny');
    expect(getByTestId('permission-card-allow').textContent).toBe('Allow');
  });

  it('keeps the legacy triad when options arrive without a select handler', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<PermissionCard request={baseRequest} onRespond={onRespond} options={options} />);

    fireEvent.click(getByTestId('permission-card-allow'));

    expect(getByTestId('permission-card-allow').textContent).toBe('Allow');
    expect(onRespond).toHaveBeenCalledWith('allow', undefined);
  });
});
