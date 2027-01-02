import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../ui/spin', () => ({ Spin: () => null }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return {
    ArrowUp: Icon,
    Check: Icon,
    Plus: Icon,
    Square: Icon,
    ChevronDown: Icon,
  };
});

import { ComposerToolbar } from '../ComposerToolbar';
import { MV_LIGHT } from '../../../../theme/tokens';
import type { ComposerConfig } from '../useComposerConfig';

const CONFIG = {
  perm: { label: 'Interactive' },
  providerColor: '#d97757',
  modelLabel: 'Sonnet',
  effortLabel: null,
  planSupported: false,
  planMode: false,
  togglePlan: vi.fn(),
} as unknown as ComposerConfig;

function toolbar(props: Partial<React.ComponentProps<typeof ComposerToolbar>> = {}) {
  const handlers = { onAttach: vi.fn(), onOpenSheet: vi.fn(), onSend: vi.fn(), onStop: vi.fn() };
  const utils = render(
    <ComposerToolbar config={CONFIG} hasContent={false} isEditing={false} {...handlers} {...props} />,
  );
  return { ...utils, ...handlers };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('ComposerToolbar send slot', () => {
  it('does not stop the agent on a double tap on Send', () => {
    const { getByTestId, rerender, onSend, onStop, ...handlers } = toolbar({ hasContent: true });
    fireEvent.click(getByTestId('composer-send'));
    expect(onSend).toHaveBeenCalledOnce();
    const { onAttach, onOpenSheet } = handlers;
    rerender(
      <ComposerToolbar
        {...{ config: CONFIG, onSend, onStop, onAttach, onOpenSheet }}
        hasContent={false}
        isEditing={false}
        isWorking
      />,
    );
    vi.advanceTimersByTime(330);
    fireEvent.click(getByTestId('composer-stop'));
    expect(onStop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    fireEvent.click(getByTestId('composer-stop'));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('is Send while idle', () => {
    const { getByTestId, queryByTestId } = toolbar();

    expect(getByTestId('composer-send')).toBeTruthy();
    expect(queryByTestId('composer-stop')).toBeNull();
  });

  it('becomes Stop while a turn runs and nothing is typed', () => {
    const { getByTestId, queryByTestId, onStop, onSend } = toolbar({ isWorking: true });

    vi.advanceTimersByTime(600);
    fireEvent.click(getByTestId('composer-stop'));

    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    expect(queryByTestId('composer-send')).toBeNull();
  });

  it('keeps Send once something is typed during a run, so the message queues', () => {
    const { getByTestId, queryByTestId } = toolbar({ isWorking: true, hasContent: true });

    expect(getByTestId('composer-send')).toBeTruthy();
    expect(queryByTestId('composer-stop')).toBeNull();
  });

  it('saves an edit in place of Send, Stop, Steer and pictures', () => {
    const { getByRole, queryByRole, onSend } = toolbar({
      isWorking: true,
      isEditing: true,
      hasContent: true,
      onSteer: vi.fn(),
    });
    for (const name of ['Add attachment', 'Steer', 'Stop']) expect(queryByRole('button', { name })).toBeNull();
    fireEvent.click(getByRole('button', { name: 'Save edit' }));
    expect(onSend).toHaveBeenCalledOnce();
  });

  it('shows a distinct stopping state once Stop was tapped', () => {
    const { getByTestId, queryByTestId } = toolbar({ isWorking: true, isStopping: true });

    expect(getByTestId('composer-stopping')).toBeTruthy();
    expect(queryByTestId('composer-stop')).toBeNull();
  });

  it.each([
    { name: 'a running turn shows Stop', props: { isWorking: true }, slot: 'composer-stop', disabled: false },
    {
      name: 'a stopping turn shows the disabled Stopping state',
      props: { isWorking: true, isStopping: true },
      slot: 'composer-stopping',
      disabled: true,
    },
    {
      name: 'an edit save keeps its confirm, disabled',
      props: { isWorking: true, isEditing: true },
      slot: 'composer-send',
      disabled: true,
    },
    { name: 'an idle chat keeps Send, disabled', props: {}, slot: 'composer-send', disabled: true },
  ])('while a send with a retained draft is pending, $name and offers no Steer', ({ props, slot, disabled }) => {
    const { getByTestId, queryByRole } = toolbar({ ...props, hasContent: true, isSending: true, onSteer: vi.fn() });

    expect(getByTestId(slot)).toHaveProperty('disabled', disabled);
    expect(queryByRole('button', { name: 'Steer' })).toBeNull();
  });
});

it('marks the permission chip when Claude reports a different mode', () => {
  const config = { ...CONFIG, effectivePermissionLabel: 'Interactive', requestedPermissionLabel: 'Auto' };
  const { getByTestId, getByText } = toolbar({ config });

  expect(getByTestId('permission-mode-mismatch')).toBeTruthy();
  expect(getByText('· Requested: Auto')).toBeTruthy();
});

it('omits the marker when there is no permission mismatch', () => {
  const { queryByTestId } = toolbar();

  expect(queryByTestId('permission-mode-mismatch')).toBeNull();
});

it('shows Auto without a marker when Claude confirms requested Auto', () => {
  const config = { ...CONFIG, permissionMode: 'auto' as const, effectivePermissionLabel: 'Auto' };
  const { getByText, queryByTestId } = toolbar({ config });

  expect(getByText('Auto')).toBeTruthy();
  expect(queryByTestId('permission-mode-mismatch')).toBeNull();
});

it.each([false, true])('steers with Send and queues with the button beside it (disabled: %s)', (sendDisabled) => {
  const onSteer = vi.fn();
  const { getByRole, getByTestId, onSend } = toolbar({
    touch: true,
    isWorking: true,
    hasContent: true,
    onSteer,
    sendDisabled,
  });
  const steer = getByRole('button', { name: 'Steer' });
  const queue = getByRole('button', { name: 'Queue message' });
  expect(getByTestId('composer-send')).toBe(steer);

  expect(steer).toHaveProperty('disabled', sendDisabled);
  expect(queue).toHaveProperty('disabled', sendDisabled);
  fireEvent.click(steer);
  expect(onSteer).toHaveBeenCalledTimes(sendDisabled ? 0 : 1);
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.click(queue);
  expect(onSend).toHaveBeenCalledTimes(sendDisabled ? 0 : 1);
  expect(onSteer).toHaveBeenCalledTimes(sendDisabled ? 0 : 1);
});

it('shows model, effort and effective permission on one button that opens the model sheet', () => {
  const config = {
    ...CONFIG,
    modelLabel: 'Claude Sonnet 4.6 Extended',
    effortLabel: 'High',
    effectivePermissionLabel: 'Unattended',
  };
  const { getByRole, onOpenSheet, container } = toolbar({ config, touch: true, contextPercent: 28.4 });
  const button = getByRole('button', { name: 'Claude Sonnet 4.6 Extended · High · Permission mode: Unattended' });
  expect(button).toHaveTextContent('Unattended');
  fireEvent.click(button);
  expect(onOpenSheet).toHaveBeenCalledWith('model');
  expect(container.querySelector('[data-accessibility-label="Context used: 28 percent"] svg')).toBeTruthy();
});

it.each([79.9, 80])('shows only mode, voice, Stop and high context while reading at %s percent', (contextPercent) => {
  const config = { ...CONFIG, planMode: true, planSupported: true };
  const { getByText, queryByText, queryByTestId, getByTestId, container } = toolbar({
    config,
    compact: true,
    isWorking: true,
    voiceButton: <span>Talk</span>,
    contextPercent,
  });
  expect(getByText('Planning')).toBeTruthy();
  expect(queryByText('Sonnet')).toBeNull();
  expect(getByText('Talk')).toBeTruthy();
  expect(getByTestId('composer-stop')).toBeEnabled();
  expect(queryByTestId('composer-send')).toBeNull();
  expect(Boolean(container.querySelector('svg'))).toBe(contextPercent >= 80);
});

it.each([
  [79.9, MV_LIGHT.text2],
  [80, MV_LIGHT.amber],
  [94.9, MV_LIGHT.amber],
  [95, MV_LIGHT.red],
])('uses the context threshold color at %s percent', (contextPercent, stroke) => {
  const { container } = toolbar({ touch: true, contextPercent });

  expect(container.querySelector('svg circle:last-child')).toHaveAttribute('stroke', stroke);
});

it.each([
  { name: 'stays in an idle chat', isWorking: false, shown: true },
  { name: 'makes room for Steer and Queue while work runs', isWorking: true, shown: false },
])('with text typed, the voice button $name', ({ isWorking, shown }) => {
  const { queryByText } = toolbar({
    isWorking,
    hasContent: true,
    onSteer: vi.fn(),
    voiceButton: <span>Talk</span>,
  });
  expect(Boolean(queryByText('Talk'))).toBe(shown);
});

it('offers only Queue while running when the adapter cannot steer', () => {
  const { getByRole, queryByRole } = toolbar({ touch: true, isWorking: true, hasContent: true });
  expect(getByRole('button', { name: 'Queue message' })).toBeEnabled();
  expect(queryByRole('button', { name: 'Steer' })).toBeNull();
});

it('never waits in the queue when only background work is left', () => {
  const onSteer = vi.fn();
  const { getByRole, queryByRole, onSend } = toolbar({ touch: true, hasContent: true, onSteer });
  expect(queryByRole('button', { name: 'Queue message' })).toBeNull();
  fireEvent.click(getByRole('button', { name: 'Send message' }));
  expect(onSteer).toHaveBeenCalledOnce();
  expect(onSend).not.toHaveBeenCalled();
});
