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
  kind: AgentMessageKind;
  body: string;
}

export interface TaskResultMarker {
  taskId: string;
  chatId: string;
  status: string;
  body: string;
}

export type ParsedAgentText =
  { type: 'agent-message'; message: AgentMessage } | { type: 'task-results'; results: TaskResultMarker[] };

const AGENT_MESSAGE_RE =
  /^<mainframe-agent-message from="([A-Za-z0-9_-]{1,64})" kind="(send|launch|task|dropped)">\n?([\s\S]*?)\n?<\/mainframe-agent-message>$/;

const TASK_RESULT_OPEN_RE =
  /<mainframe-task-result task="([A-Za-z0-9_-]{1,128})" chat="([A-Za-z0-9_-]{1,64})" status="([a-z_]+)"(?: effort="[a-z_]+")?>/y;
const TASK_RESULT_CLOSE = '</mainframe-task-result>';
const TASK_RESULT_TAG_RE = /<mainframe-task-result |<\/mainframe-task-result>/g;

export function parseAgentMessage(text: string): AgentMessage | null {
  const match = AGENT_MESSAGE_RE.exec(text.trim());
  if (!match) return null;
  return { fromChatId: match[1]!, kind: match[2] as AgentMessageKind, body: match[3]!.trim() };
}

/**
 * Every task-result block, or null unless the whole message is made of them. A result's text can quote the markers:
 * a nested block opens on its own line inside it, and a closing tag within a later line is text. A closing tag that
 * starts its line, or shares the block's opening line, ends the block, and anything but another block after it makes
 * the message the user's own words.
 */
export function parseTaskResults(text: string): TaskResultMarker[] | null {
  const trimmed = text.trim();
  const results: TaskResultMarker[] = [];
  for (let at = 0; at < trimmed.length;) {
    const open = openingAt(trimmed, at);
    const close = open && blockEnd(trimmed, at + open[0].length);
    if (!open || close === null) return null;
    const body = trimmed.slice(at + open[0].length, close).trim();
    results.push({ taskId: open[1]!, chatId: open[2]!, status: open[3]!, body });
    const rest = trimmed.slice(close + TASK_RESULT_CLOSE.length).trimStart();
    at = trimmed.length - rest.length;
  }
  return results.length ? results : null;
}

function openingAt(text: string, index: number): RegExpExecArray | null {
  TASK_RESULT_OPEN_RE.lastIndex = index;
  return TASK_RESULT_OPEN_RE.exec(text);
}

/** Where the block whose body starts at `from` closes, or null when it never does or prose follows its boundary. */
function blockEnd(text: string, from: number): number | null {
  let depth = 1;
  let scanned = from;
  let openingLine = true;
  TASK_RESULT_TAG_RE.lastIndex = from;
  for (let tag = TASK_RESULT_TAG_RE.exec(text); tag; tag = TASK_RESULT_TAG_RE.exec(text)) {
    // Only the stretch since the previous tag is searched, so long lines stay linear.
    const newline = text.slice(scanned, tag.index).lastIndexOf('\n');
    const ownLine = newline >= 0 && text.slice(scanned + newline, tag.index).trim() === '';
    if (newline >= 0) openingLine = false;
    scanned = tag.index;
    if (tag[0] !== TASK_RESULT_CLOSE) {
      if (ownLine && openingAt(text, tag.index)) depth++;
      continue;
    }
    if (--depth > 0) continue;
    const boundary = ownLine || openingLine;
    const rest = text.slice(tag.index + TASK_RESULT_CLOSE.length).trimStart();
    if (!rest || (boundary && openingAt(rest, 0))) return tag.index;
    if (boundary) return null;
    depth = 1;
  }
  return null;
}

export function parseAgentText(text: string): ParsedAgentText | null {
  const message = parseAgentMessage(text);
  if (message) return { type: 'agent-message', message };
  const results = parseTaskResults(text);
  return results ? { type: 'task-results', results } : null;
}
