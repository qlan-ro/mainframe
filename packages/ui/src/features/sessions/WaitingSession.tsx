import { useSyncExternalStore } from 'react';
import { gateKind, simpleQuestion } from '../request-toasts/request-model';
import { StateWord } from '../shared/StateWord';
import { chatControllerRegistry } from './runtime/chat-controller-registry';
import { useNow } from '@/lib/use-now';
import { formatCompactTime } from './compact-time';

const noop = () => {};

export function WaitingSession({ id, detail = false, updatedAt }: { id: string; detail?: boolean; updatedAt: number }) {
  const controller = useSyncExternalStore(chatControllerRegistry.subscribe, () => chatControllerRegistry.get(id));
  const permissions = useSyncExternalStore(
    (listener) => controller?.subscribeState(listener) ?? noop,
    () => controller?.getState().interactions.permissions,
  );
  const entry = permissions && Object.values(permissions)[0];
  const now = useNow();
  const kind = entry && gateKind(entry);
  const preview =
    entry &&
    (kind === 'question'
      ? simpleQuestion(entry.request.input.questions)?.question
      : kind === 'tool'
        ? entry.request.toolName
        : undefined);
  const label = kind ? (
    <StateWord state={kind === 'tool' ? 'permission' : kind} />
  ) : (
    <span className="text-warning">Needs you</span>
  );
  if (!detail) return label;
  return (
    <div className="text-meta text-muted-foreground">
      {label} · {formatCompactTime(entry?.askedAt ?? updatedAt, now)}
      {preview && <p className="line-clamp-2 break-words text-popover-foreground">{preview}</p>}
    </div>
  );
}
