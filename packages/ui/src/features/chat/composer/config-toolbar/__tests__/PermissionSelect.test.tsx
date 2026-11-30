/**
 * PermissionSelect — behavior tests.
 *
 * Behaviors covered:
 *  - Default label is "Interactive" when chat.permissionMode is unset and no
 *    provider default is configured.
 *  - Todo #235: a configured provider default permission mode
 *    (providerDefaults.defaultMode) shows pre-send when chat.permissionMode
 *    is unset — the composer must not silently show "Interactive" for a user
 *    who configured "Unattended" (yolo) as their default.
 *  - An explicit chat.permissionMode always wins over providerDefaults.defaultMode.
 *  - Todo #325: the Claude-only 'auto' mode is offered only when the resolved
 *    adapter advertises capabilities.autoMode, its label still resolves when the
 *    option is filtered out, and it reads as a caution rather than as the
 *    destructive treatment Unattended keeps.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AdapterInfo, Chat, ProviderConfig } from '@qlan-ro/mainframe-types';
import { CombinedSelect } from '../CombinedSelect';
import { PermissionSelect } from '../PermissionSelect';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeChat(overrides?: Partial<Chat>): Chat {
  return {
    id: 'chat-1',
    projectId: 'proj-1',
    adapterId: 'claude',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    lastContextTokensInput: 0,
    temporary: false,
    noProject: false,
    ...overrides,
  };
}

function makeAdapter(capabilities: AdapterInfo['capabilities']): AdapterInfo {
  return {
    id: 'claude',
    name: 'Claude',
    description: '',
    installed: true,
    models: [],
    capabilities,
  };
}

function renderSelect(chat: Chat, providerDefaults?: ProviderConfig, adapter?: AdapterInfo) {
  return render(
    <TooltipProvider>
      <PermissionSelect chat={chat} setPermissionMode={vi.fn()} providerDefaults={providerDefaults} adapter={adapter} />
    </TooltipProvider>,
  );
}

/** Radix menus open on pointerdown, not click. */
async function openMenu(): Promise<void> {
  fireEvent.pointerDown(screen.getByTestId('composer-permission-mode-select'), { button: 0 });
  await screen.findByTestId('composer-permission-mode-select-option-default');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

it.each([true, false])('shows the permission footer only while planning (%s)', async (planMode) => {
  renderSelect(makeChat({ planMode }));
  await openMenu();
  const note = screen.queryByText('Plan mode is active. Your choice applies once the plan is approved.');
  if (planMode) {
    expect(note).toBeInTheDocument();
    expect(note?.previousElementSibling).toHaveAttribute('role', 'separator');
  } else {
    expect(note).toBeNull();
  }
});

describe('PermissionSelect — default label with no providerDefaults', () => {
  it('shows "Interactive" when chat.permissionMode is unset', () => {
    renderSelect(makeChat({ permissionMode: undefined }));
    expect(screen.getByTestId('composer-permission-mode-select').textContent).toContain('Interactive');
  });
});

describe('PermissionSelect — providerDefaults.defaultMode fallback', () => {
  it('shows "Unattended" when chat.permissionMode is unset but providerDefaults.defaultMode is yolo', () => {
    renderSelect(makeChat({ permissionMode: undefined }), { defaultMode: 'yolo' });
    expect(screen.getByTestId('composer-permission-mode-select').textContent).toContain('Unattended');
  });

  it('shows "Auto-Edits" when providerDefaults.defaultMode is acceptEdits', () => {
    renderSelect(makeChat({ permissionMode: undefined }), { defaultMode: 'acceptEdits' });
    expect(screen.getByTestId('composer-permission-mode-select').textContent).toContain('Auto-Edits');
  });
});

describe('PermissionSelect — explicit chat.permissionMode wins over providerDefaults', () => {
  it('shows "Auto-Edits" (chat mode) even when providerDefaults.defaultMode is yolo', () => {
    renderSelect(makeChat({ permissionMode: 'acceptEdits' }), { defaultMode: 'yolo' });
    expect(screen.getByTestId('composer-permission-mode-select').textContent).toContain('Auto-Edits');
  });
});

describe('PermissionSelect — Auto is gated on the adapter capability (todo #325)', () => {
  it('offers Auto when the adapter advertises capabilities.autoMode', async () => {
    renderSelect(makeChat(), undefined, makeAdapter({ planMode: true, autoMode: true }));
    await openMenu();
    expect(screen.getByTestId('composer-permission-mode-select-option-auto')).toBeTruthy();
  });

  it('omits Auto when the adapter reports autoMode: false', async () => {
    renderSelect(makeChat(), undefined, makeAdapter({ planMode: true, autoMode: false }));
    await openMenu();
    expect(screen.queryByTestId('composer-permission-mode-select-option-auto')).toBeNull();
  });

  it('omits Auto when the capabilities object has no autoMode key (placeholder adapter)', async () => {
    renderSelect(makeChat(), undefined, makeAdapter({ planMode: false }));
    await openMenu();
    expect(screen.queryByTestId('composer-permission-mode-select-option-auto')).toBeNull();
  });

  it('omits Auto when no adapter is resolved yet', async () => {
    renderSelect(makeChat());
    await openMenu();
    expect(screen.queryByTestId('composer-permission-mode-select-option-auto')).toBeNull();
  });

  it('labels the trigger "Auto" for a stored auto mode even with no adapter resolved', () => {
    renderSelect(makeChat({ permissionMode: 'auto' }));
    expect(screen.getByTestId('composer-permission-mode-select').textContent).toContain('Auto');
    expect(screen.getByTestId('composer-permission-mode-select').textContent).not.toContain('auto');
  });
});

describe('PermissionSelect — D19: reverses #325 — Auto and Unattended both read as warning, not destructive', () => {
  it('tints the trigger text-warning when Auto is the current mode, with no chip tint', () => {
    renderSelect(makeChat({ permissionMode: 'auto' }));
    const trigger = screen.getByTestId('composer-permission-mode-select');
    expect(trigger.className).toContain('text-warning');
    expect(trigger.className).not.toContain('text-destructive');
    expect(trigger.className).not.toContain('bg-warning-surface');
  });

  it('tints the trigger text-warning AND gives it a warning-tinted chip when Unattended is the current mode', () => {
    renderSelect(makeChat({ permissionMode: 'yolo' }));
    const trigger = screen.getByTestId('composer-permission-mode-select');
    expect(trigger.className).toContain('text-warning');
    expect(trigger).toHaveClass('border', 'border-warning-border');
    expect(trigger.className).toContain('bg-warning-surface');
    expect(trigger.className).not.toContain('text-destructive');
  });

  it('gives both the Auto and Unattended option labels the same warning ink — the chip only distinguishes the trigger', async () => {
    renderSelect(makeChat(), undefined, makeAdapter({ planMode: true, autoMode: true }));
    await openMenu();

    const autoLabel = within(screen.getByTestId('composer-permission-mode-select-option-auto')).getByText('Auto');
    expect(autoLabel.className).toContain('text-warning');
    expect(autoLabel.className).not.toContain('text-destructive');

    const yoloLabel = within(screen.getByTestId('composer-permission-mode-select-option-yolo')).getByText('Unattended');
    expect(yoloLabel.className).toContain('text-warning');
    expect(yoloLabel.className).not.toContain('text-destructive');
  });
});

it('reserves room for the full standalone planning status', () => {
  renderSelect(makeChat({ permissionMode: 'acceptEdits', planMode: true }));
  const status = 'Planning · then Auto-Edits';
  const trigger = screen.getByRole('button', { name: `Permission mode: ${status}` });
  expect(trigger).toHaveAttribute('title', status);
  expect(trigger).toHaveClass('shrink-0');
  expect(trigger).toHaveTextContent(status);
  expect(trigger.querySelector('.truncate')).toBeNull();
});

function renderCombined(planMode: boolean) {
  const model = { id: 'spark', label: 'GPT-5.3-Codex-Spark' };
  const adapter = { ...makeAdapter({ planMode: true }), models: [model] };
  render(
    <TooltipProvider>
      <CombinedSelect
        chat={makeChat({ permissionMode: 'yolo', planMode })}
        adapters={[adapter]}
        adapter={adapter}
        model={model}
        disabled={false}
        locked={false}
        draftMode={false}
        setAdapter={vi.fn()}
        setModel={vi.fn()}
        setEffort={vi.fn()}
        setFeature={vi.fn()}
        setPermissionMode={vi.fn()}
      />
    </TooltipProvider>,
  );
  return model;
}

it('draws the combined Unattended border on the trigger only', () => {
  const model = renderCombined(false);
  const trigger = screen.getByRole('button', { name: `Model and permissions: ${model.label} · Unattended` });
  expect(trigger).toHaveClass('border', 'border-warning-border');
  expect(within(trigger).getByText('Unattended')).not.toHaveClass('border');
});

it('shows the post-plan mode in the combined selector and lets the model truncate', () => {
  const model = renderCombined(true);
  const status = 'Planning · then Unattended';
  const trigger = screen.getByRole('button', { name: `Model and permissions: ${model.label} · ${status}` });
  expect(within(trigger).getByText(status)).toHaveClass('shrink-0');
  expect(within(trigger).getByText(/GPT-5.3-Codex-Spark/)).toHaveClass('truncate');
});

it.each([
  ['default', 'Interactive'],
  ['acceptEdits', 'Auto-Edits'],
  ['plan', 'Planning'],
] as const)('shows reported %s and identifies requested Auto', (effectivePermissionMode, label) => {
  renderSelect(makeChat({ permissionMode: 'auto', effectivePermissionMode }));
  const trigger = screen.getByTestId('composer-permission-mode-select');
  expect(trigger).toHaveTextContent(label);
  expect(trigger).toHaveAccessibleName(/Requested: Auto/);
  expect(screen.getByTestId('permission-mode-mismatch')).toBeVisible();
});

it('keeps Auto selected in the menu and allows requesting it again', async () => {
  const setPermissionMode = vi.fn();
  render(
    <TooltipProvider>
      <PermissionSelect
        chat={makeChat({ permissionMode: 'auto', effectivePermissionMode: 'default' })}
        adapter={makeAdapter({ planMode: true, autoMode: true })}
        setPermissionMode={setPermissionMode}
      />
    </TooltipProvider>,
  );
  await openMenu();
  const auto = screen.getByTestId('composer-permission-mode-select-option-auto');
  expect(auto).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(auto);
  expect(setPermissionMode).toHaveBeenCalledExactlyOnceWith('auto');
});
