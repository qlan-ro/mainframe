import { isSideChat } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import type { Chat, ChatSegment, HandoffSummary, ProviderSwitchMarker } from '@qlan-ro/mainframe-types';

type HandoffDetails = Pick<HandoffSummary, 'itemCount' | 'omittedCount' | 'fellBackToFresh'>;

export type ProviderSwitchDetails = Pick<
  ProviderSwitchMarker,
  'segmentId' | 'kind' | 'fromAdapterName' | 'toAdapterId' | 'toAdapterName' | 'toModel' | 'resumed'
> & {
  previous: Pick<ProviderSwitchMarker['previous'], 'turnCount' | 'totalTokensInput'>;
  handoff: HandoffDetails | null;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function parseHandoff(raw: unknown): HandoffDetails | null {
  if (!isRecord(raw)) return null;
  return {
    itemCount: num(raw.itemCount),
    omittedCount: num(raw.omittedCount),
    fellBackToFresh: raw.fellBackToFresh === true,
  };
}

/** Structural read of `ItemMeta.providerSwitch`; `null` unless the fields the divider needs are present. */
export function parseProviderSwitchMarker(raw: unknown): ProviderSwitchDetails | null {
  if (!isRecord(raw)) return null;
  const { segmentId, kind, toAdapterId, toAdapterName } = raw;
  if (typeof segmentId !== 'string' || typeof toAdapterId !== 'string' || typeof toAdapterName !== 'string')
    return null;
  if (kind !== 'initial' && kind !== 'provider_switch' && kind !== 'context_reset') return null;
  const previous = isRecord(raw.previous) ? raw.previous : {};
  return {
    segmentId,
    kind,
    fromAdapterName: typeof raw.fromAdapterName === 'string' ? raw.fromAdapterName : '',
    toAdapterId,
    toAdapterName,
    toModel: typeof raw.toModel === 'string' ? raw.toModel : null,
    resumed: raw.resumed === true,
    previous: { turnCount: num(previous.turnCount), totalTokensInput: num(previous.totalTokensInput) },
    handoff: parseHandoff(raw.handoff),
  };
}

function handoffCounts(items: number, omitted: number): string {
  const noun = items === 1 ? 'item' : 'items';
  return omitted === 0 ? `${items} ${noun}` : `${items} ${noun}, ${omitted} omitted`;
}

/** The divider's one-line label; the same text the daemon emits as the fallback for clients without rendering. */
export function providerSwitchLabel(marker: ProviderSwitchDetails): string {
  const to = marker.toAdapterName;
  if (marker.kind === 'context_reset') return `New ${to} session · earlier context cleared`;
  const handoff = marker.handoff;
  if (!handoff) {
    return marker.resumed
      ? `Back to ${to} · resumes its earlier session with your next message`
      : `Switched to ${to} · context hands off with your next message`;
  }
  const counts = handoffCounts(handoff.itemCount, handoff.omittedCount);
  if (handoff.fellBackToFresh) return `Back to ${to} · new session · context handed off (${counts})`;
  if (marker.resumed) return `Back to ${to} · resumed earlier session · caught up (${counts})`;
  return `Switched to ${to} · context handed off (${counts})`;
}

/** The expanded divider's lines: target model, the closed segment's totals, and why a return started fresh. */
export function providerSwitchDetails(marker: ProviderSwitchDetails, modelLabel: string | null): string[] {
  const lines = [modelLabel ? `${marker.toAdapterName} · ${modelLabel}` : marker.toAdapterName];
  const turns = marker.previous.turnCount === 1 ? '1 turn' : `${marker.previous.turnCount} turns`;
  if (marker.fromAdapterName) {
    lines.push(
      `${marker.fromAdapterName}: ${turns} · ${marker.previous.totalTokensInput.toLocaleString('en-US')} tokens in`,
    );
  }
  if (marker.handoff?.fellBackToFresh) {
    lines.push(`${marker.toAdapterName}'s earlier session was too full to catch up, so a new one started.`);
  }
  return lines;
}

/** Whether `adapterId` already ran a resumable session in this chat. */
export function hasEarlierSession(
  segments: readonly Pick<ChatSegment, 'adapterId' | 'nativeSessionId' | 'borrowed'>[],
  adapterId: string,
): boolean {
  return segments.some((s) => s.adapterId === adapterId && s.nativeSessionId != null && !s.borrowed);
}

/**
 * Why switching provider is refused right now, or null when open. Mirrors the
 * daemon's refusal table so the tabs disable with the same copy before a
 * request is made; the daemon stays authoritative.
 */
export function providerSwitchBlockedReason(
  chat: Chat | undefined,
  live: { queuedCount: number; running: boolean },
  fromName: string,
): string | null {
  if (!chat) return null;
  if (isSideChat(chat) && chat.parentChatId) return "Side chats keep their parent's provider";
  if (chat.temporary) return "Temporary chats can't switch providers";
  if (live.running || chat.processState === 'working' || chat.displayStatus === 'waiting') {
    return 'Wait for the current turn to finish or interrupt it';
  }
  if (live.queuedCount > 0) return 'Send or cancel queued messages before switching providers';
  if ((chat.backgroundActivity?.total ?? 0) > 0) {
    return `${fromName} is still running background agents or commands, and switching would end them. Wait for them to finish, or press Stop, then switch.`;
  }
  return null;
}

export function describeProviderSwitch(from: string, to: string, returning: boolean) {
  if (returning) {
    return {
      title: `Go back to ${to}?`,
      body: `${from}'s session stops here. ${to} resumes its earlier session in this chat and gets what happened since, with your next message.`,
      confirmLabel: `Switch to ${to}`,
    };
  }
  return {
    title: `Continue this chat in ${to}?`,
    body: `${from}'s session stops here. Your next message goes to ${to}, along with up to ~16k tokens of this chat's history, so it can pick up where ${from} left off.`,
    confirmLabel: `Switch to ${to}`,
  };
}
