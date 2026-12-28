import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  hasEarlierSession,
  parseProviderSwitchMarker,
  providerSwitchBlockedReason,
  providerSwitchDetails,
  providerSwitchLabel,
} from '../chat-segments';

const RAW_MARKER = {
  segmentId: 'seg_2',
  kind: 'provider_switch',
  fromAdapterId: 'claude',
  toAdapterId: 'codex',
  fromAdapterName: 'Claude',
  toAdapterName: 'Codex',
  toModel: 'gpt-5.5',
  resumed: false,
  previous: {
    adapterId: 'claude',
    model: null,
    turnCount: 3,
    totalCost: 0.4,
    totalTokensInput: 12345,
    totalTokensOutput: 99,
  },
  handoff: null,
};

function marker(overrides: Record<string, unknown> = {}) {
  const parsed = parseProviderSwitchMarker({ ...RAW_MARKER, ...overrides });
  if (!parsed) throw new Error('fixture marker failed to parse');
  return parsed;
}

describe('parseProviderSwitchMarker', () => {
  it('reads the fields the divider needs', () => {
    expect(parseProviderSwitchMarker(RAW_MARKER)).toEqual({
      segmentId: 'seg_2',
      kind: 'provider_switch',
      fromAdapterName: 'Claude',
      toAdapterId: 'codex',
      toAdapterName: 'Codex',
      toModel: 'gpt-5.5',
      resumed: false,
      previous: { turnCount: 3, totalTokensInput: 12345 },
      handoff: null,
    });
  });

  it('rejects anything that is not a marker', () => {
    expect(parseProviderSwitchMarker(undefined)).toBeNull();
    expect(parseProviderSwitchMarker('Switched to Codex')).toBeNull();
    expect(parseProviderSwitchMarker({ ...RAW_MARKER, kind: 'mystery' })).toBeNull();
    expect(parseProviderSwitchMarker({ ...RAW_MARKER, segmentId: 7 })).toBeNull();
  });
});

describe('providerSwitchLabel', () => {
  it('labels a switch whose handoff has not been built yet', () => {
    expect(providerSwitchLabel(marker())).toBe('Switched to Codex · context hands off with your next message');
  });

  it('labels a return to an earlier session', () => {
    expect(providerSwitchLabel(marker({ resumed: true }))).toBe(
      'Back to Codex · resumes its earlier session with your next message',
    );
  });

  it('counts the handoff, dropping the omitted part at zero and singularising one item', () => {
    const handoff = (itemCount: number, omittedCount: number, fellBackToFresh = false) => ({
      id: 'h1',
      strategy: 'full',
      status: 'delivered',
      itemCount,
      omittedCount,
      fellBackToFresh,
    });
    expect(providerSwitchLabel(marker({ handoff: handoff(12, 0) }))).toBe(
      'Switched to Codex · it has the conversation so far',
    );
    expect(providerSwitchLabel(marker({ handoff: handoff(1, 2) }))).toBe(
      'Switched to Codex · it has the conversation so far, with 2 items left out',
    );
    expect(providerSwitchLabel(marker({ resumed: true, handoff: handoff(4, 0) }))).toBe(
      'Back to Codex · resumed earlier session · caught up',
    );
    expect(providerSwitchLabel(marker({ resumed: true, handoff: handoff(4, 1, true) }))).toBe(
      'Back to Codex · new session · it has the conversation so far, with 1 item left out',
    );
  });

  it('labels a context reset on the same provider', () => {
    expect(providerSwitchLabel(marker({ kind: 'context_reset' }))).toBe('New Codex session · earlier context cleared');
  });
});

describe('providerSwitchDetails', () => {
  it('names the target model and the closed segment totals', () => {
    expect(providerSwitchDetails(marker(), 'GPT-5.5')).toEqual([
      'Codex · GPT-5.5',
      'Claude: 3 turns · 12,345 tokens in',
    ]);
  });

  it('explains a fallback to a fresh session', () => {
    const lines = providerSwitchDetails(
      marker({
        resumed: true,
        previous: { turnCount: 1, totalTokensInput: 5 },
        handoff: { itemCount: 1, omittedCount: 0, fellBackToFresh: true },
      }),
      null,
    );
    expect(lines).toEqual([
      'Codex',
      'Claude: 1 turn · 5 tokens in',
      "Codex's earlier session was too full to catch up, so a new one started.",
    ]);
  });
});

describe('hasEarlierSession', () => {
  const segment = (adapterId: string, nativeSessionId: string | null, borrowed = false) => ({
    id: `seg_${adapterId}`,
    adapterId,
    nativeSessionId,
    borrowed,
  });

  it('is true only for a resumable, owned session of that provider', () => {
    expect(hasEarlierSession([segment('claude', 'ns_1'), segment('codex', 'ns_2')], 'codex')).toBe(true);
    expect(hasEarlierSession([segment('claude', 'ns_1')], 'codex')).toBe(false);
    expect(hasEarlierSession([segment('codex', null)], 'codex')).toBe(false);
    expect(hasEarlierSession([segment('codex', 'ns_2', true)], 'codex')).toBe(false);
  });
});

describe('providerSwitchBlockedReason', () => {
  const chat = { id: 'c1', adapterId: 'claude' } as Chat;
  const idle = { queuedCount: 0, running: false };
  const devServer = { id: 'b-1', kind: 'bash', description: 'dev server', startedAt: 1000 } as const;

  it('is open for an idle chat', () => {
    expect(providerSwitchBlockedReason(chat, idle, 'Claude')).toBeNull();
  });

  it('refuses while a turn runs or waits on a permission', () => {
    const copy = 'Wait for the current turn to finish or interrupt it';
    expect(providerSwitchBlockedReason(chat, { ...idle, running: true }, 'Claude')).toBe(copy);
    expect(providerSwitchBlockedReason({ ...chat, processState: 'working' }, idle, 'Claude')).toBe(copy);
    expect(providerSwitchBlockedReason({ ...chat, displayStatus: 'waiting' }, idle, 'Claude')).toBe(copy);
  });

  it('refuses with queued messages', () => {
    expect(providerSwitchBlockedReason(chat, { ...idle, queuedCount: 1 }, 'Claude')).toBe(
      'Send or cancel queued messages before switching providers',
    );
  });

  it('refuses temporary and side chats', () => {
    expect(providerSwitchBlockedReason({ ...chat, temporary: true } as Chat, idle, 'Claude')).toBe(
      "Temporary chats can't switch providers",
    );
    expect(providerSwitchBlockedReason({ ...chat, temporary: true, parentChatId: 'p' } as Chat, idle, 'Claude')).toBe(
      "Side chats keep their parent's provider",
    );
  });

  it('is open beside a command from before a daemon restart', () => {
    const tasks = [{ ...devServer, recovered: true }];
    const left = { ...chat, backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks } } as Chat;
    expect(providerSwitchBlockedReason(left, idle, 'Claude')).toBeNull();
  });

  it('refuses while background work would be ended', () => {
    const busy = { ...chat, backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks: [devServer] } } as Chat;
    expect(providerSwitchBlockedReason(busy, idle, 'Claude')).toBe(
      'Claude is still running background agents or commands, and switching would end them. Wait for them to finish, or press Stop, then switch.',
    );
  });
});
