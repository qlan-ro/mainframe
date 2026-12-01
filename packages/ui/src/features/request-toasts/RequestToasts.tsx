import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuiState } from '@assistant-ui/react';
import type { AcpChatController } from '../chat/controller/acp-chat-controller';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useSessionItems } from '../chat/orchestration/use-session-items';
import { RequestToastCard, describeGate, type RequestToast } from './RequestToastCard';
import { gateKind, groupRequests, type GateKind } from './request-model';
import { useRequestToastPreferences } from './request-toast-preferences';
import type { ChatPermissionEntry } from '../chat/controller/chat-thread-state';
import { mfToast } from '@/lib/toast';
import type { ReplyFn } from '../chat/gates/gate-types';

type Report = (chatId: string, requests: RequestToast[]) => void;

interface ObserveProps {
  chatId: string;
  session: string;
  port: number;
  busy: boolean;
  showGates: boolean;
  enabled: Partial<Record<GateKind, boolean>>;
  report: Report;
}

function permissionToasts(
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
  controller: AcpChatController;
}

function worktreeToasts(
  offers: ReturnType<AcpChatController['getState']>['worktreeOffers'],
  { chatId, session, busy, restarting, controller }: WorktreeToastContext,
): RequestToast[] {
  const requests: RequestToast[] = Object.values(offers).map((offer) => ({
    chatId,
    session,
    key: JSON.stringify([chatId, 'worktree', offer.worktreePath]),
    time: offer.detectedAt,
    title: offer.worktreePath === restarting ? 'Switching worktree' : 'New worktree',
    kind: 'worktree' as const,
    description: `${offer.branchName || offer.worktreePath.split('/').pop()}. ${
      offer.worktreePath === restarting
        ? 'Restarting the agent…'
        : busy
          ? 'Available after the current response finishes.'
          : 'Switching restarts the agent. History carries over.'
    }`,
    actions: [
      {
        id: 'switch-session',
        label: 'Switch session',
        disabled: busy || restarting !== null,
        run: () => controller.acceptWorktreeOffer(offer.worktreePath),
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
      description: `${restarting.split('/').pop()}. Restarting the agent…`,
      actions: [],
    });
  }
  return requests;
}

function RequestProbe(props: ObserveProps) {
  const { chatId, port, session, showGates, report, busy, enabled } = props;
  const registered = useSyncExternalStore(chatControllerRegistry.subscribe, () => chatControllerRegistry.get(chatId));
  const controller = registered ?? chatControllerRegistry.getOrCreate(chatId, port);
  const permissions = useSyncExternalStore(
    (listener) => controller.subscribeState(listener),
    () => controller.getState().interactions.permissions,
  );
  const offers = useSyncExternalStore(
    (listener) => controller.subscribeState(listener),
    () => controller.getState().worktreeOffers,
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
    const reply: ReplyFn = async (response, optionId) => {
      await controller.replyToPermission(response, optionId);
    };
    const gates = showGates ? permissionToasts(Object.values(permissions), chatId, session, enabled, reply) : [];
    const worktrees = worktreeToasts(offers, {
      chatId,
      session,
      busy,
      restarting: switching?.phase === 'restarting' ? switching.worktreePath : null,
      controller,
    });
    report(chatId, [...gates, ...worktrees]);
  }, [chatId, session, busy, showGates, enabled, permissions, offers, switching, controller, report]);

  return null;
}

function RequestStack({ requests }: { requests: readonly RequestToast[] }) {
  const stack = useRef<HTMLElement>(null);
  const displacedFocus = useRef<string | null>(null);
  const rememberFocus = useCallback((key: string) => {
    displacedFocus.current = key;
  }, []);
  const groups = groupRequests(requests);

  useLayoutEffect(() => {
    const key = displacedFocus.current;
    displacedFocus.current = null;
    if (!key || document.activeElement !== document.body) return;
    const index = groups
      .filter((group) => group.length > 1)
      .findIndex((group) => group.some((item) => item.key === key));
    if (index >= 0) stack.current?.querySelectorAll('summary')[index]?.focus();
  });

  if (!requests.length) return null;
  return (
    <section
      ref={stack}
      aria-label="Pending requests"
      aria-live="polite"
      data-testid="request-toast-stack"
      className="z-10 mx-auto flex max-h-[35vh] w-full max-w-[456px] shrink-0 flex-col gap-2 overflow-auto px-2 py-2"
    >
      {groups.map((group) => {
        const first = group[0]!;
        if (group.length === 1)
          return <RequestToastCard key={first.key} request={first} onFocusedDetach={rememberFocus} />;
        return (
          <details key={first.chatId} className="rounded-lg bg-tooltip p-3 text-tooltip-foreground shadow-md">
            <summary
              data-testid="request-toast-session-group"
              className="cursor-pointer rounded-sm text-sm focus-visible:focus-line"
            >
              {first.session} · {group.length} pending requests
            </summary>
            {group.map((request) => (
              <RequestToastCard key={request.key} request={request} />
            ))}
          </details>
        );
      })}
    </section>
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

  return (
    <>
      {probes.map(([id, item]) => (
        <RequestProbe
          key={`${port}:${id}`}
          chatId={id}
          session={item.title || 'Untitled session'}
          port={port}
          busy={item.custom.isRunning === true && !item.custom.hasPending}
          showGates={hasGateToasts && item.custom.hasPending && id !== active}
          enabled={enabled}
          report={report}
        />
      ))}
      <RequestStack
        requests={probes.flatMap(([id, item]) =>
          (byChat[id] ?? []).filter(
            (request) => request.kind === 'worktree' || (hasGateToasts && item.custom.hasPending && id !== active),
          ),
        )}
      />
    </>
  );
}
