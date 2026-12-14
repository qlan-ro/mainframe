import { describe, it, expect, vi } from 'vitest';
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
    Shield: Icon,
    ClipboardList: Icon,
    ClipboardCheck: () => React.createElement('span', { 'data-testid': 'plan-check' }),
    Square: Icon,
    ChevronDown: Icon,
  };
});

import { ComposerToolbar } from '../ComposerToolbar';
import { MV_LIGHT } from '../../../../theme/tokens';
import type { ComposerConfig } from '../useComposerConfig';

const CONFIG = {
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

describe('ComposerToolbar send slot', () => {
  it('is Send while idle', () => {
    const { getByTestId, queryByTestId } = toolbar();

    expect(getByTestId('composer-send')).toBeTruthy();
    expect(queryByTestId('composer-stop')).toBeNull();
  });

  it('becomes Stop while a turn runs and nothing is typed', () => {
    const { getByTestId, queryByTestId, onStop, onSend } = toolbar({ isWorking: true });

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

  it('keeps the edit confirm while editing a queued message mid-run', () => {
    const { getByTestId, queryByTestId } = toolbar({ isWorking: true, isEditing: true });

    expect(getByTestId('composer-send')).toBeTruthy();
    expect(queryByTestId('composer-stop')).toBeNull();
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

    expect(getByTestId('composer-primary-actions').firstElementChild).toBe(getByTestId(slot));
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

it.each([false, true])('routes Steer and Queue message separately (disabled: %s)', (sendDisabled) => {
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
  expect(getByTestId('composer-steer')).toBe(steer);

  expect(steer).toHaveProperty('disabled', sendDisabled);
  expect(queue).toHaveProperty('disabled', sendDisabled);
  fireEvent.click(steer);
  expect(onSteer).toHaveBeenCalledTimes(sendDisabled ? 0 : 1);
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.click(queue);
  expect(onSend).toHaveBeenCalledTimes(sendDisabled ? 0 : 1);
  expect(onSteer).toHaveBeenCalledTimes(sendDisabled ? 0 : 1);
});

it('renders a borderless touch toolbar with a disabled send and an accessible gauge', () => {
  const { getByTestId, container } = toolbar({ touch: true, contextPercent: 28.4 });
  for (const id of ['composer-attach', 'composer-chip-model', 'composer-chip-permission', 'composer-send']) {
    const button = getByTestId(id);
    expect(button.style.backgroundColor).toBe('');
    expect(button.style.height).toBe('44px');
  }
  expect(getByTestId('composer-send')).toBeDisabled();
  expect(container.querySelector('[data-accessibility-label="Context used: 28 percent"] svg')).toBeTruthy();
});

it.each(['Opus 5.5', 'Claude Sonnet 4.6 Extended'])(
  'uses a fixed-width permission icon with an accessible label when Plan and context usage are visible (%s)',
  (modelLabel) => {
    const config = {
      ...CONFIG,
      modelLabel,
      effortLabel: 'High',
      effectivePermissionLabel: 'Unattended',
      requestedPermissionLabel: 'Auto',
      planSupported: true,
    };
    const { getByRole, getByText, onOpenSheet } = toolbar({ config, touch: true, contextPercent: 28 });
    const model = getByRole('button', { name: `${modelLabel} · High` });
    const permission = getByRole('button', { name: 'Permission mode: Unattended · Requested: Auto' });

    expect(model.style.flexShrink).toBe('1');
    expect(permission.style.width).toBe('44px');
    expect(permission.textContent).toBe('');
    fireEvent.click(permission);
    expect(onOpenSheet).toHaveBeenCalledWith('perm');
    expect(getByText(modelLabel).textContent).toBe(modelLabel);
    expect(getByText('High').parentElement).toBe(getByText(modelLabel).parentElement);
    expect(getByRole('button', { name: 'Plan mode' })).toBeTruthy();
  },
);

it('keeps the full model label accessible while freeing toolbar space for Steer', () => {
  const config = { ...CONFIG, modelLabel: 'Opus 5.5', effortLabel: 'High', planSupported: true, planMode: true };
  const { getByRole, getByTestId, queryByText } = toolbar({
    config,
    touch: true,
    isWorking: true,
    hasContent: true,
    onSteer: vi.fn(),
  });

  expect(getByRole('button', { name: 'Opus 5.5 · High' })).toBeTruthy();
  expect(queryByText('High')).toBeNull();
  expect(getByTestId('plan-check')).toBeTruthy();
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

it('offers only Queue while running when the adapter cannot steer', () => {
  const { getByRole, queryByTestId } = toolbar({ touch: true, isWorking: true, hasContent: true });
  expect(getByRole('button', { name: 'Queue message' })).toBeEnabled();
  expect(queryByTestId('composer-steer')).toBeNull();
});
