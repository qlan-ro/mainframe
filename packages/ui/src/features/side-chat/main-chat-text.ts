/** The main chat's words for a new side chat: its latest finished replies and what they answer, within a limit. */
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { TurnCache } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-cache';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { TurnRowBook, type TurnRows } from '@qlan-ro/mainframe-client-core/controller/turn-row-book';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../chat/controller/acp-chat-controller';
import { chatTurnScope } from '../chat/messages/turn/chat-turns';
import { normalizeMessage } from '../chat/view-model/aui-bridge';
import { TranscriptConverter } from '../chat/view-model/convert-acp-item';

/** About 10,000 tokens. */
export const MAX_CHARS = 40_000;
const PAGE_ITEMS = 200;
const MAX_PAGES = 5;

export interface MainChatText {
  text: string;
  /** Older messages were left out. */
  cut: boolean;
  /** When the last reply in it was written. */
  until?: Date;
}

const BETWEEN = '\n\n';

interface Finished {
  /** Newest first, and only as many as the limit can take, plus one. */
  lines: string[];
  size: number;
  until?: Date;
}

type Normal = ReturnType<typeof normalizeMessage>;

/** Reads back from the newest message and stops once the limit is passed. */
function finished(normal: readonly Normal[], state: ChatThreadState, rows: TurnRows, cache: TurnCache): Finished {
  const { slices, turns } = buildTurns(normal, chatTurnScope({ ...state, turnRows: rows }), cache);
  const read: Finished = { lines: [], size: 0 };
  const add = (line: string) => {
    read.size += line.length + (read.lines.length > 0 ? BETWEEN.length : 0);
    read.lines.push(line);
  };
  for (let at = normal.length - 1; at >= 0 && read.size <= MAX_CHARS; at--) {
    const message = normal[at]!;
    const meta = messageMeta(message);
    const slice = slices.get(message.id);
    if (slice && !turns.get(slice.turnKey)?.running && !meta?.errorText) {
      const reply = slice.answer.flatMap(({ part }) => (part.type === 'text' ? [part.text] : [])).join('\n');
      if (reply) {
        add(`Assistant: ${reply}`);
        read.until ??= message.createdAt;
      }
    }
    // What nothing has answered yet is not part of a finished turn.
    const asked = message.role === 'user' && !meta?.hiddenPromptEvent && !meta?.pending && !meta?.queued;
    if (!asked || read.lines.length === 0) continue;
    const text = meta?.cleanText ?? message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
    if (text) add(`You: ${text}`);
  }
  return read;
}

/** At most `length` characters, never half of a pair. */
function cutTo(line: string, length: number): string {
  const last = line.charCodeAt(length - 1);
  return line.slice(0, line.length > length && last >= 0xd800 && last <= 0xdbff ? length - 1 : length);
}

function newest({ lines, size, until }: Finished, more: boolean): MainChatText {
  if (size <= MAX_CHARS) return { text: [...lines].reverse().join(BETWEEN), cut: more, until };
  // The last line read is the one that passed the limit.
  const kept = lines.length > 1 ? lines.slice(0, -1) : [cutTo(lines[0]!, MAX_CHARS)];
  return { text: kept.reverse().join(BETWEEN), cut: true, until };
}

/** The converter hands an unchanged message back as the same object, so its normal form stays the same one too. */
function normalizer() {
  const made = new WeakMap<object, Normal>();
  return (message: Parameters<typeof normalizeMessage>[0]): Normal => {
    const normal = made.get(message) ?? normalizeMessage(message);
    made.set(message, normal);
    return normal;
  };
}

/** Reads above the loaded messages on a copy, so the main chat's own window and scroll position stay as they are. */
export async function readMainChat(controller: AcpChatController): Promise<MainChatText> {
  await controller.load();
  const state = controller.getState();
  if (state.loadState.type !== 'ready') throw new Error('The session’s history is unavailable');
  const shown = new Set(state.messages.map(({ id }) => id));
  const older = new AcpItemAccumulator();
  const rows = new TurnRowBook();
  const converter = new TranscriptConverter();
  const normalize = normalizer();
  const cache = new TurnCache();
  const loaded = state.messages.map(normalize);
  let read = finished(loaded, state, state.turnRows, cache);
  let { hasMore, floorItemId } = controller.liveHistory;
  for (let page = 0; page < MAX_PAGES && hasMore && floorItemId && read.size <= MAX_CHARS; page++) {
    const copy = await controller.copyHistory(floorItemId, PAGE_ITEMS);
    if (!copy?.firstItemId || copy.stale || copy.firstItemId === floorItemId) break;
    older.prepend(copy.updates ?? []);
    rows.addHistory(copy.turnRows ?? [], 'above');
    const above = converter.convert(older.itemsInOrder, () => new Date(0)).filter(({ id }) => !shown.has(id));
    const turnRows = new Map([...rows.current, ...state.turnRows]);
    read = finished([...above.map(normalize), ...loaded], state, turnRows, cache);
    ({ hasBefore: hasMore, firstItemId: floorItemId } = copy);
  }
  return newest(read, hasMore);
}
