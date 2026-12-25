import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuiState } from '@assistant-ui/react';
import type { AcpChatController } from '../chat/controller/acp-chat-controller';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { sessionFolder } from '@/features/sessions/session-folder';
import { confirmLeavingFolder } from '@/features/shared/confirm-unsaved-files';
import { useProjectsStore } from '@/store/projects';
import { useSessionItems } from '../chat/orchestration/use-session-items';
import { RequestGroupBody, RequestToastBody, describeGate, type RequestToast } from './RequestToastBody';
import { gateKind, groupRequests, type GateKind } from './request-model';
import { useRequestToastPreferences } from './request-toast-preferences';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { mfToast, type MfRequestToast } from '@/lib/toast';
import type { ReplyFn } from '../chat/gates/gate-types';

type Report = (chatId: string, requests: RequestToast[]) => void;

interface ObserveProps {
  chatId: string;
  session: string;
  port: number;
  busy: boolean;
  place: SessionItem['custom'];
  showGates: boolean;
  showOffers: boolean;
  enabled: Partial<Record<GateKind, boolean>>;
  report: Report;
}

export function permissionToasts(
  entries: readonly ChatPermissionEntry[],
  chatId: string,
  session: string,
  enabled: ObserveProps['enabled'],
  reply: ReplyFn,
) {
  return entries
    .filter((entry) => enabled[gateKind(entry)] === true)
    .map((entry) => ({
      ...describeGate(entry, reply, chatId),
      kind: 'gate' as const,
      key: JSON.stringify([chatId, 'gate', entry.requestId]),
      chatId,
      session,
      time: entry.askedAt,
    }));
}

interface WorktreeToastContext {
  chatId: string;
  session: string;
  busy: boolean;
  restarting: string | null;
  folder?: string;
  controller: Pick<AcpChatController, 'acceptWorktreeOffer' | 'dismissWorktreeOffer'>;
}

export function worktreeToasts(
  offers: ReturnType<AcpChatController['getState']>['worktreeOffers'],
  { chatId, session, busy, restarting, folder, controller }: WorktreeToastContext,
): RequestToast[] {
  const requests: RequestToast[] = Object.values(offers).map((offer) => ({
    chatId,
    session,
    key: JSON.stringify([chatId, 'worktree', offer.worktreePath]),
    time: offer.detectedAt,
    title: offer.worktreePath === restarting ? 'Switching worktree' : 'New worktree',
    kind: 'worktree' as const,
    asks: 'worktree' as const,
    description: `${offer.branchName || offer.worktreePath.split('/').pop()}. ${
      offer.worktreePath === restarting
        ? 'Restarting the agent…'
        : busy
          ? 'Available after the current response finishes.'
          : 'Moving restarts the agent. History carries over.'
    }`,
    actions: [
      {
        id: 'switch-session',
        label: 'Move to worktree',
        main: true,
        disabled: busy || restarting !== null,
        run: async () => {
          if (await confirmLeavingFolder(folder)) await controller.acceptWorktreeOffer(offer.worktreePath);
        },
      },
      {
        id: 'stay-here',
        label: 'Stay here',
        disabled: restarting !== null,
        run: () => controller.dismissWorktreeOffer(offer.worktreePath),
      },
    ],
  }));
  if (restarting && !offers[restarting]) {
    requests.push({
      chatId,
      session,
      key: JSON.stringify([chatId, 'worktree', restarting]),
      time: Date.now(),
      title: 'Switching worktree',
      kind: 'worktree',
      asks: 'worktree',
      description: `${restarting.split('/').pop()}. Restarting the agent…`,
      actions: [],
    });
  }
  return requests;
}

function RequestProbe(props: ObserveProps) {
  const { chatId, port, session, showGates, showOffers, report, busy, place, enabled } = props;
  const folder = useProjectsStore((s) => sessionFolder(place, s.projects));
  const registered = useSyncExternalStore(chatControllerRegistry.subscribe, () => chatControllerRegistry.get(chatId));
  const controller = registered ?? chatControllerRegistry.getOrCreate(chatId, port);
  const permissions = useSyncExternalStore(
    (listener) => controller.subscribeState(listener),
    () => controller.getState().interactions.permissions,
  );
  const offers = useSyncExternalStore(
    (listener) => controller.subscribeState(listener),
    () => (showOffers ? controller.getState().worktreeOffers : null),
  );
  const switching = useSyncExternalStore(
    (listener) => controller.subscribeState(listener),
    () => controller.getState().switching,
  );

  useEffect(() => controller.subscribeLive(false), [controller]);
  useEffect(() => {
    if (!showGates) return;
    const stop = controller.subscribeLive();
    const release = controller.holdActive();
    return () => {
      release();
      stop();
    };
  }, [controller, showGates]);
  useEffect(() => () => report(chatId, []), [chatId, report]);
  useEffect(() => {
    if (switching?.phase !== 'settled') return;
    mfToast.success('Session switched worktree', { description: switching.worktreePath, chatId });
    controller.clearWorktreeSwitch();
  }, [switching, controller, chatId]);

  useEffect(() => {
    const reply: ReplyFn = (response, optionId) => controller.replyToPermission(response, optionId);
    const gates = showGates ? permissionToasts(Object.values(permissions), chatId, session, enabled, reply) : [];
    const worktrees = worktreeToasts(offers ?? {}, {
      chatId,
      session,
      busy,
      restarting: switching?.phase === 'restarting' ? switching.worktreePath : null,
      folder,
      controller,
    });
    report(chatId, [...gates, ...worktrees]);
  }, [chatId, session, busy, folder, showGates, enabled, permissions, offers, switching, controller, report]);

  return null;
}

const groupToastKey = (chatId: string) => JSON.stringify([chatId, 'group']);

/**
 * Keeps one sonner toast per request (or per session, once grouped) in step
 * with `requests`. A request toast is persistent and owned here: it goes when
 * its request does. When a focused request folds into its session's group,
 * focus moves to that group's summary.
 *
 * Each raise after a dismissal gets a fresh sonner id: sonner merges a toast
 * raised under an id still leaving the screen into the leaving one, which then
 * can never be dismissed.
 */
export function useRequestToastSync(requests: readonly RequestToast[]) {
  const shown = useRef(new Map<string, string>());
  const generation = useRef(0);
  const pendingFocus = useRef<string | null>(null);
  const claimFocus = useCallback((key: string) => {
    if (pendingFocus.current !== key) return false;
    pendingFocus.current = null;
    return true;
  }, []);

  useEffect(() => {
    const raised = new Map<string, string>();
    const foldedInto = new Map<string, string>();
    const raise = (key: string, toast: Omit<MfRequestToast, 'id'>) => {
      const id = shown.current.get(key) ?? `${key}#${++generation.current}`;
      raised.set(key, id);
      mfToast.request({ id, ...toast });
    };
    for (const group of groupRequests(requests)) {
      const first = group[0]!;
      const tone = group.some((request) => request.kind === 'gate') ? 'warning' : 'info';
      if (group.length === 1) {
        raise(first.key, {
          tone,
          title: `${first.title} · ${first.session}`,
          body: <RequestToastBody request={first} />,
        });
        continue;
      }
      const key = groupToastKey(first.chatId);
      for (const request of group) foldedInto.set(request.key, key);
      raise(key, {
        tone,
        title: first.session,
        body: <RequestGroupBody requests={group} claimFocus={() => claimFocus(key)} />,
      });
    }
    const focused = document.activeElement?.closest('[data-request-key]')?.getAttribute('data-request-key');
    for (const [key, id] of shown.current) {
      if (raised.has(key)) continue;
      if (focused === key && foldedInto.has(key)) pendingFocus.current = foldedInto.get(key)!;
      mfToast.dismiss(id);
    }
    shown.current = raised;
  }, [requests, claimFocus]);

  useEffect(
    () => () => {
      for (const id of shown.current.values()) mfToast.dismiss(id);
      shown.current = new Map();
    },
    [],
  );
}

function sessionCandidates(items: SessionItem[], active: string | undefined) {
  const sessions = new Map<string, SessionItem>();
  for (const item of items) {
    const id = item.remoteId;
    if (id && (item.id === id || !sessions.has(id))) sessions.set(id, item);
  }
  for (const [id, item] of Array.from(sessions)) {
    const side = item.custom.sideChatId;
    if (!side || !item.custom.sideChatWaiting || id === active || sessions.has(side)) continue;
    sessions.set(side, {
      ...item,
      title: `${item.title || 'Untitled session'} · Side chat`,
      custom: { ...item.custom, hasPending: true, isRunning: false },
    });
  }
  return sessions;
}

export function RequestToasts({ port }: { port: number }) {
  const active = useAuiState((s) => s.threadListItem?.remoteId ?? s.threadListItem?.id);
  const items = useSessionItems();
  const enabled = useRequestToastPreferences((s) => s.enabled);
  const showOffers = useRequestToastPreferences((s) => s.worktreeOffers);
  const hasGateToasts = Object.values(enabled).some(Boolean);
  const [byChat, setByChat] = useState<Record<string, RequestToast[]>>({});
  const report: Report = useCallback((chatId, requests) => {
    setByChat((previous) => {
      if (!requests.length && !previous[chatId]) return previous;
      const next = { ...previous };
      if (requests.length) next[chatId] = requests;
      else delete next[chatId];
      return next;
    });
  }, []);
  const sessions = sessionCandidates(items, active);
  const probes = Array.from(sessions).filter(([, item]) => item.status === 'regular' && item.custom.status !== 'ended');

  const requests = probes.flatMap(([id, item]) =>
    (byChat[id] ?? []).filter(
      (request) => request.kind === 'worktree' || (hasGateToasts && item.custom.hasPending && id !== active),
    ),
  );
  useRequestToastSync(requests);

  return (
    <>
      {probes.map(([id, item]) => (
        <RequestProbe
          key={`${port}:${id}`}
          chatId={id}
          session={item.title || 'Untitled session'}
          port={port}
          busy={item.custom.isRunning === true && !item.custom.hasPending}
          place={item.custom}
          showGates={hasGateToasts && item.custom.hasPending && id !== active}
          showOffers={showOffers}
          enabled={enabled}
          report={report}
        />
      ))}
    </>
  );
}
