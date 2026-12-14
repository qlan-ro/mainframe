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
  /<mainframe-task-result task="([A-Za-z0-9_-]{1,128})" chat="([A-Za-z0-9_-]{1,64})" status="([a-z_]+)"(?: effort="[a-z_]+")?>/g;
const TASK_RESULT_CLOSE = '</mainframe-task-result>';

export function parseAgentMessage(text: string): AgentMessage | null {
  const match = AGENT_MESSAGE_RE.exec(text.trim());
  if (!match) return null;
  return { fromChatId: match[1]!, kind: match[2] as AgentMessageKind, body: match[3]!.trim() };
}

/**
 * Every task-result block, or null unless the whole message is made of them. A result's text can quote the markers,
 * so a block ends only where the message does or where another opens right after a closing tag.
 */
export function parseTaskResults(text: string): TaskResultMarker[] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('<mainframe-task-result ') || !trimmed.endsWith(TASK_RESULT_CLOSE)) return null;
  const opens = [...trimmed.matchAll(TASK_RESULT_OPEN_RE)].filter(
    ({ index }) => index === 0 || trimmed.slice(0, index).trimEnd().endsWith(TASK_RESULT_CLOSE),
  );
  if (opens[0]?.index !== 0) return null;
  return opens.map((open, at) => {
    const end = opens[at + 1]?.index ?? trimmed.length;
    const block = trimmed.slice(open.index + open[0].length, end).trimEnd();
    const body = block.slice(0, -TASK_RESULT_CLOSE.length).trim();
    return { taskId: open[1]!, chatId: open[2]!, status: open[3]!, body };
  });
}

export function parseAgentText(text: string): ParsedAgentText | null {
  const message = parseAgentMessage(text);
  if (message) return { type: 'agent-message', message };
  const results = parseTaskResults(text);
  return results ? { type: 'task-results', results } : null;
}
