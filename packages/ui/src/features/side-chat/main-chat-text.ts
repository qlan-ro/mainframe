/** The main chat's words for a new side chat: its latest finished replies and what they answer, within a limit. */
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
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

interface Finished {
  lines: string[];
  size: number;
  until?: Date;
}

function finished(messages: readonly TranscriptMessageLike[], state: ChatThreadState, rows: TurnRows): Finished {
  const normal = messages.map(normalizeMessage);
  const { slices, turns } = buildTurns(normal, chatTurnScope({ ...state, turnRows: rows }));
  const lines: string[] = [];
  let end = 0;
  let until: Date | undefined;
  for (const message of normal) {
    const meta = messageMeta(message);
    if (message.role === 'user' && !meta?.hiddenPromptEvent && !meta?.pending && !meta?.queued) {
      const text = meta?.cleanText ?? message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
      if (text) lines.push(`You: ${text}`);
    }
    const slice = slices.get(message.id);
    if (!slice || turns.get(slice.turnKey)?.running || meta?.errorText) continue;
    const reply = slice.answer.flatMap(({ part }) => (part.type === 'text' ? [part.text] : [])).join('\n');
    if (!reply) continue;
    end = lines.push(`Assistant: ${reply}`);
    until = message.createdAt;
  }
  const kept = lines.slice(0, end);
  return { lines: kept, size: kept.reduce((sum, line) => sum + line.length, 0), until };
}

function newest({ lines, until }: Finished, more: boolean): MainChatText {
  let left = MAX_CHARS;
  let from = lines.length;
  while (from > 0 && lines[from - 1]!.length <= left) left -= lines[--from]!.length;
  const kept = from === lines.length ? lines.slice(-1).map((line) => line.slice(0, MAX_CHARS)) : lines.slice(from);
  return { text: kept.join('\n\n'), cut: more || from > 0, until };
}

/** Reads above the loaded messages on a copy, so the main chat's own window and scroll position stay as they are. */
export async function readMainChat(controller: AcpChatController): Promise<MainChatText> {
  await controller.load();
  const state = controller.getState();
  if (state.loadState.type !== 'ready') throw new Error('Chat history is unavailable');
  const shown = new Set(state.messages.map(({ id }) => id));
  const older = new AcpItemAccumulator();
  const rows = new TurnRowBook();
  const converter = new TranscriptConverter();
  let read = finished(state.messages, state, state.turnRows);
  let { hasMore, floorItemId } = controller.liveHistory;
  for (let page = 0; page < MAX_PAGES && hasMore && floorItemId && read.size < MAX_CHARS; page++) {
    const copy = await controller.copyHistory(floorItemId, PAGE_ITEMS);
    if (!copy?.firstItemId || copy.stale || copy.firstItemId === floorItemId) break;
    older.prepend(copy.updates ?? []);
    rows.addHistory(copy.turnRows ?? [], 'above');
    const above = converter.convert(older.itemsInOrder, () => new Date(0)).filter(({ id }) => !shown.has(id));
    read = finished([...above, ...state.messages], state, new Map([...rows.current, ...state.turnRows]));
    ({ hasBefore: hasMore, firstItemId: floorItemId } = copy);
  }
  return newest(read, hasMore);
}
