/** The transcript's dividers: idle and ordinary compaction, and a provider switch. */
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo, ProviderSwitchMarker } from '@qlan-ro/mainframe-types';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAdaptersStore } from '@/store/adapters';
import { convertAcpItems } from '../../view-model/convert-acp-item';
import { workerLink } from '@/features/session-moves/worker-identity';
import { SystemMessage } from '../SystemMessage';

const state = vi.hoisted(() => ({ meta: {}, text: '' }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (value: unknown) => unknown) => selector({ message: { id: 'm' } }),
  MessagePrimitive: {
    Root: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Parts: ({ components }: { components: { Text: (part: { text: string }) => ReactNode } }) =>
      state.text ? <components.Text text={state.text} /> : null,
  },
}));
vi.mock('../../view-model/message-data', async (original) => ({
  ...(await original<object>()),
  useMainframeMeta: () => state.meta,
}));

function show(meta: MainframeMessageMeta) {
  state.meta = meta;
  render(
    <TooltipProvider delayDuration={0}>
      <SystemMessage />
    </TooltipProvider>,
  );
}
const idle = (tokens: { beforeTokens?: number; afterTokens?: number }): MainframeMessageMeta => ({
  isCompacted: true,
  compaction: { origin: 'idle', requestId: 'request-1', sessionGeneration: 'generation-1', ...tokens },
});

/** The switch's meta as it reaches the system message, through the converter. */
function switched(overrides: Partial<ProviderSwitchMarker> = {}): MainframeMessageMeta {
  const providerSwitch: ProviderSwitchMarker = {
    segmentId: 'seg_1',
    kind: 'provider_switch',
    fromAdapterId: 'claude',
    toAdapterId: 'codex',
    fromAdapterName: 'Claude',
    toAdapterName: 'Codex',
    toModel: 'codex-pro',
    resumed: false,
    previous: {
      adapterId: 'claude',
      model: 'model-a',
      turnCount: 3,
      totalCost: 0.5,
      totalTokensInput: 12000,
      totalTokensOutput: 800,
    },
    handoff: null,
    ...overrides,
  };
  const [container] = convertAcpItems(
    [
      {
        kind: 'message',
        id: 'segdiv-seg_1',
        role: 'agent',
        content: [{ type: 'text', text: 'Switched to Codex' }],
        meta: { '_mainframe.dev': { kind: 'system', providerSwitch } },
      },
    ],
    () => new Date(0),
  );
  expect(container!.role).toBe('system');
  return (container!.metadata!.custom as { mainframe: MainframeMessageMeta }).mainframe;
}
const handoff = (itemCount: number, omittedCount: number, fellBackToFresh = false) =>
  ({ id: 'ho_1', strategy: 'full', status: 'delivered', itemCount, omittedCount, fellBackToFresh }) as const;

beforeEach(() =>
  useAdaptersStore.setState({
    byId: { codex: { id: 'codex', name: 'Codex', models: [{ id: 'codex-pro', label: 'Codex Pro' }] } as AdapterInfo },
  }),
);

it.each([
  [{ beforeTokens: 197000, afterTokens: 19000 }, 'Compacted while idle · 197k → 19k tokens'],
  [{ beforeTokens: 197000 }, 'Compacted while idle'],
  [{ afterTokens: 19000 }, 'Compacted while idle'],
])('marks an idle compaction with its complete token counts only: %o', (tokens, label) => {
  show(idle(tokens));
  const marker = screen.getByTestId('idle-compaction-m');
  expect(marker.textContent).toBe(label);
  expect(screen.getByRole('separator')).toBe(marker);
  expect(marker).toHaveAttribute('data-variant', 'separator');
  expect(marker.querySelector('[data-slot="marker-icon"] svg')).not.toBeNull();
  expect(screen.queryByTestId('chat-compaction-pill')).toBeNull();
});

it('keeps the ordinary compaction’s own label', () => {
  show({ isCompacted: true });
  expect(screen.getByRole('separator', { name: 'Context compacted · the agent continues from a summary' })).toBe(
    screen.getByTestId('chat-compaction-pill'),
  );
  expect(screen.queryByText('Compacted while idle')).toBeNull();
});

it('draws both compactions in one style', () => {
  show({ isCompacted: true });
  const ordinary = screen.getByTestId('chat-compaction-pill');
  show(idle({}));
  const line = screen.getByTestId('idle-compaction-m');
  expect(line.className).toBe(ordinary.className);
  expect(line.querySelector('svg')?.outerHTML).toBe(ordinary.querySelector('svg')?.outerHTML);
});

it.each<[Partial<ProviderSwitchMarker>, string]>([
  [{}, 'Switched to Codex · context hands off with your next message'],
  [{ handoff: handoff(12, 3) }, 'Switched to Codex · it has the conversation so far, with 3 items left out'],
  [{ resumed: true }, 'Back to Codex · resumes its earlier session with your next message'],
  [{ resumed: true, handoff: handoff(1, 0) }, 'Back to Codex · resumed earlier session · caught up'],
  [{ handoff: handoff(4, 0, true) }, 'Back to Codex · new session · it has the conversation so far'],
  [{ kind: 'context_reset', toAdapterName: 'Claude' }, 'New Claude session · earlier context cleared'],
])('marks a provider switch %o as “%s”', (overrides, label) => {
  show(switched(overrides));
  expect(screen.getByTestId('chat-provider-switch-marker-seg_1').textContent).toBe(label);
  expect(screen.getByTestId('chat-provider-switch-logo-seg_1')).toBeInTheDocument();
});

it('explains a divider on hover', async () => {
  const hint = async (meta: MainframeMessageMeta) => {
    show(meta);
    await userEvent.hover(screen.getByRole('separator'));
    const { textContent } = await screen.findByRole('tooltip');
    cleanup();
    return textContent;
  };
  const previous = 'Claude: 3 turns · 12,000 tokens in';
  expect(await hint(idle({}))).toBe('Compacted before the prompt cache expired, so returning to this chat is cheaper.');
  expect(await hint(switched())).toBe(`Codex · Codex Pro${previous}`);
  expect(await hint(switched({ toModel: null, handoff: handoff(1, 0, true) }))).toBe(
    `Codex${previous}Codex's earlier session was too full to catch up, so a new one started.`,
  );
});

const STUDIO = 'a'.repeat(32);
it.each([
  [
    'a worker this desktop knows',
    { worker: `worker:${STUDIO}`, commits: 2, files: ['src/cart.ts'], fileCount: 5, branch: 'cart-2' },
    'Moved from Studio2 commits, src/cart.ts and 4 more files came along. The branch here is cart-2.',
  ],
  [
    'a worker it never saw, with nothing but the conversation',
    { worker: 'worker:b2', commits: 0, files: [], fileCount: 0 },
    'Moved from another worker',
  ],
  [
    'a worker that kept files back',
    { worker: 'worker:b2', commits: 0, files: [], fileCount: 0, leftOut: ['.env', 'a.pem', 'b.pem', 'c.pem', 'd.pem'] },
    'Moved from another worker.env, a.pem, b.pem and 2 more files stayed there.',
  ],
  [
    'another person',
    { person: 'Olivia Hart', commits: 0, files: ['src/cart.ts'], fileCount: 1 },
    'Handed off by Olivia Hartsrc/cart.ts came along. Later edits to the original stay separate.',
  ],
])('says that a chat came from %s', async (_from, moved, text) => {
  await workerLink({ identity: async () => ({ id: STUDIO }) }, 'Studio');
  show(switched({ moved }));
  expect(screen.getByTestId('chat-moved-note-seg_1').textContent).toBe(text);
  expect(screen.queryByText(/Switched to/)).toBeNull();
});

it('shows what a new worktree could not get as a failure with its reason', () => {
  state.text = 'Couldn’t copy .env.test. No permission to read it.';
  show({});
  state.text = '';
  const pill = screen.getByTestId('chat-worktree-failure');
  expect(pill.textContent).toContain('Couldn’t copy .env.test.');
  expect(pill.textContent).toContain('No permission to read it.');
});
