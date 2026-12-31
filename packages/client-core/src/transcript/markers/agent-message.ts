/**
 * Whole-message markers the daemon's orchestration MCP server writes, so a
 * message another agent sent never reads as the user's own words:
 *
 *   `<mainframe-agent-message from="<chatId>" kind="send|launch|task|dropped">…</…>`
 *       a `chat_send` / `chat_launch` prompt, a delegated task prompt, or a
 *       `dropped` notice (a queued `chat_send` the ceiling re-check refused
 *       at delivery time — `from` carries the TARGET chat it was headed to,
 *       not a sender; see `mainframe-orchestration::lifecycle::notify_send_dropped`)
 *   `<mainframe-task-result task="<taskId>" chat="<childChatId>" status="…" effort="…">…</…>`
 *       one finished task (no effort when unknown); several sibling results batch into one message
 *
 * The daemon mirrors the agent-message parse in `message_markers.rs` so a chat
 * an agent launched is titled after its prompt, not the marker.
 */

export type AgentMessageKind = 'send' | 'launch' | 'task' | 'dropped';

export interface AgentMessage {
  fromChatId: string;
  /** The sender's title when it wrote the message; only a delegated task says it. */
  fromTitle?: string;
  kind: AgentMessageKind;
  body: string;
}

export interface TaskResultMarker {
  taskId: string;
  chatId: string;
  status: string;
  /** The automation whose run this is. Its result is no other chat's. */
  automation?: string;
  body: string;
}

export type ParsedAgentText =
  { type: 'agent-message'; message: AgentMessage } | { type: 'task-results'; results: TaskResultMarker[] };

const AGENT_MESSAGE_RE =
  /^<mainframe-agent-message from="([A-Za-z0-9_-]{1,64})" kind="(send|launch|task|dropped)">\n?([\s\S]*?)\n?<\/mainframe-agent-message>$/;

/** What `delegate_task` tells the agent about its caller. The attribution line says it to the reader. */
const TASK_PREFACE_RE =
  /^This is a task delegated by chat [A-Za-z0-9_-]{1,64} \("([\s\S]*?)"\)\. Your final reply is returned to it as the task result\.\s*/;

/** What the daemon tells an assistant about a run of its automation. The line above the answer names it to the reader. */
const RUN_PREFACE_RE = /^Your automation "([\s\S]*?)" (?:ran|failed)\. Tell the user what matters in it\.\s*/;
const RUN_REPORT = 'report_run_';

const TASK_RESULT_OPEN_RE =
  /<mainframe-task-result task="([A-Za-z0-9_-]{1,128})" chat="([A-Za-z0-9_-]{1,64})" status="([a-z_]+)"(?: effort="[a-z_]+")?>/y;
const TASK_RESULT_CLOSE = '</mainframe-task-result>';
const TASK_RESULT_TAG_RE = /<mainframe-task-result |<\/mainframe-task-result>/g;

export function parseAgentMessage(text: string): AgentMessage | null {
  const match = AGENT_MESSAGE_RE.exec(text.trim());
  if (!match) return null;
  const message = { fromChatId: match[1]!, kind: match[2] as AgentMessageKind, body: match[3]!.trim() };
  const preface = message.kind === 'task' ? TASK_PREFACE_RE.exec(message.body) : null;
  if (!preface) return message;
  return { ...message, fromTitle: preface[1], body: message.body.slice(preface[0].length) };
}

/**
 * Every task-result block, or null unless the whole message is made of them. A result's text can quote the markers:
 * valid blocks nest wherever they open, and a marker inside an inline code span is text. Only whitespace may sit
 * between blocks, so prose beside a complete block makes the message the user's own words.
 */
export function parseTaskResults(text: string): TaskResultMarker[] | null {
  const trimmed = text.trim();
  const results: TaskResultMarker[] = [];
  let block: { open: RegExpExecArray; from: number } | null = null;
  let depth = 0;
  let quoted = false;
  let scanned = 0;
  TASK_RESULT_TAG_RE.lastIndex = 0;
  for (let tag = TASK_RESULT_TAG_RE.exec(trimmed); tag; tag = TASK_RESULT_TAG_RE.exec(trimmed)) {
    const between = trimmed.slice(scanned, tag.index);
    scanned = tag.index;
    if (!block) {
      const open = between.trim() === '' ? openingAt(trimmed, tag.index) : null;
      if (!open) return null;
      block = { open, from: tag.index + open[0].length };
      [depth, quoted, scanned] = [1, false, block.from];
      continue;
    }
    quoted = inCodeSpan(quoted, between);
    if (quoted) continue;
    if (tag[0] !== TASK_RESULT_CLOSE) {
      if (openingAt(trimmed, tag.index)) depth++;
      continue;
    }
    if (--depth > 0) continue;
    const [, taskId, chatId, status] = block.open;
    const body = trimmed.slice(block.from, tag.index).trim();
    const run = taskId!.startsWith(RUN_REPORT) ? RUN_PREFACE_RE.exec(body) : null;
    results.push({
      taskId: taskId!,
      chatId: chatId!,
      status: status!,
      ...(run ? { automation: run[1], body: body.slice(run[0].length) } : { body }),
    });
    block = null;
    scanned = tag.index + TASK_RESULT_CLOSE.length;
  }
  return !block && results.length && trimmed.slice(scanned).trim() === '' ? results : null;
}

function openingAt(text: string, index: number): RegExpExecArray | null {
  TASK_RESULT_OPEN_RE.lastIndex = index;
  return TASK_RESULT_OPEN_RE.exec(text);
}

/** Whether an inline code span is open after `between`, given whether one was open before it. */
function inCodeSpan(open: boolean, between: string): boolean {
  const newline = between.lastIndexOf('\n');
  const ticks = between.slice(newline + 1).split('`').length - 1;
  return (newline < 0 && open) !== (ticks % 2 === 1);
}

export function parseAgentText(text: string): ParsedAgentText | null {
  const message = parseAgentMessage(text);
  if (message) return { type: 'agent-message', message };
  const results = parseTaskResults(text);
  return results ? { type: 'task-results', results } : null;
}
