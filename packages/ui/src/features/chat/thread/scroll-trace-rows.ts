export function opaqueTraceId(id: string): string {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const rowKinds = {
  'chat-user-message': 'user',
  'chat-assistant-message': 'assistant',
  'chat-system-message': 'notification-divider',
  'chat-time-marker': 'notification-divider',
} as const;

type RowKind = (typeof rowKinds)[keyof typeof rowKinds] | 'local' | 'turn-header' | 'work' | 'answer' | 'other';
export const ROW_CHANGE_PX = 24;

type Row = { id: string; kind: RowKind; height: number; element: HTMLElement };
type Rows = Map<string | Element, Row>;

function rowKind(element: HTMLElement, id: string | undefined): RowKind {
  if (id?.startsWith('local:')) return 'local';
  const kind = element.dataset.traceRowKind;
  if (kind === 'turn-header' || kind === 'answer' || kind === 'work' || kind === 'notification-divider') return kind;
  const testId = element.dataset.testid as keyof typeof rowKinds | undefined;
  return testId && Object.prototype.hasOwnProperty.call(rowKinds, testId) ? rowKinds[testId] : 'other';
}

function snapshot(list: Element | null, anonymous: WeakMap<Element, string>, nextId: () => string): Rows {
  const rows: Rows = new Map();
  for (const child of list?.children ?? []) {
    if (!(child instanceof HTMLElement)) continue;
    const messageId = child.dataset.messageId;
    const id = messageId ?? anonymous.get(child) ?? nextId();
    if (!messageId) anonymous.set(child, id);
    rows.set(messageId ?? child, { id, kind: rowKind(child, messageId), height: child.offsetHeight, element: child });
  }
  return rows;
}

const identify = ({ id, kind }: Row) => [opaqueTraceId(id), kind] as const;

function diffRows(previous: Rows, current: Rows, force: boolean) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [key, row] of current) {
    const before = previous.get(key);
    if (!before) added.push([...identify(row), row.height]);
    else if (before.height !== row.height) changed.push({ row, delta: row.height - before.height });
  }
  for (const [key, row] of previous) {
    if (!current.has(key)) removed.push([...identify(row), row.height]);
  }
  if (!force && !changed.some(({ delta }) => Math.abs(delta) > ROW_CHANGE_PX)) return;
  changed.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { added, removed, changed: changed.slice(0, 5).map(({ row, delta }) => [...identify(row), delta]) };
}

export function trackTraceRows(content: HTMLElement, viewport: HTMLElement) {
  const anonymous = new WeakMap<Element, string>();
  let sequence = 0;
  const read = () =>
    snapshot(content.querySelector('[data-testid="chat-message-list"]'), anonymous, () => `row:${++sequence}`);
  let previous = read();
  let height = viewport.scrollHeight;
  return (scrollHeight: number, force: boolean) => {
    const current = read();
    const delta = scrollHeight - height;
    const diff = diffRows(previous, current, force || Math.abs(delta) > ROW_CHANGE_PX);
    previous = current;
    height = scrollHeight;
    if (!diff) return;
    const viewportTop = viewport.getBoundingClientRect().top;
    const anchor = Array.from(current.values()).find(
      ({ element }) => element.getBoundingClientRect().top >= viewportTop,
    );
    return { delta, ...diff, ...(anchor && { anchor: identify(anchor) }) };
  };
}
