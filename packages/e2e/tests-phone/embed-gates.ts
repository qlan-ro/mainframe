/**
 * Gate requests as the daemon sends them to a client that advertises
 * `capabilities.elicitation.form`, as the embed does: a tool permission is a
 * `session/request_permission`, an AskUserQuestion is an `elicitation/create` form.
 */
export interface Question {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
}

const NS = '_mainframe.dev';

/** A gate's JSON-RPC id: `gate-` and the ControlRequest's id, live and on redelivery alike. */
export const gateRpcId = (requestId: string) => `gate-${requestId}`;

export function isGateReply(frame: { id?: unknown; method?: unknown }): boolean {
  return typeof frame.id === 'string' && frame.id.startsWith('gate-') && frame.method === undefined;
}

export function permissionFrame(sessionId: string, toolName: string, input: object) {
  const controlRequest = { requestId: 'garden-gate', toolUseId: 'garden-edit', toolName, input, suggestions: [] };
  return {
    id: gateRpcId(controlRequest.requestId),
    method: 'session/request_permission',
    params: {
      sessionId,
      title: `Allow ${toolName} to run?`,
      subject: { type: 'tool_call', toolCall: { toolCallId: `tool:${controlRequest.toolUseId}` } },
      options: [
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
      ],
      _meta: { [NS]: { controlRequest } },
    },
  };
}

function questionProperty({ question, header, options }: Question) {
  const choices = options.map(({ label, description }) => ({
    const: label,
    title: label,
    ...(description && { description }),
  }));
  return { title: header ?? question, ...(header && { description: question }), type: 'string', oneOf: choices };
}

const OTHER_PROPERTY = {
  type: 'string',
  title: 'Other answer',
  description: 'Write your own answer if no choice fits.',
};

export function questionFrame(sessionId: string, questions: Question[]) {
  const controlRequest = {
    requestId: 'garden-question',
    toolUseId: 'garden-ask',
    toolName: 'AskUserQuestion',
    input: { questions },
    suggestions: [],
  };
  const fields = questions.map((_, index) => ({ field: `q${index}`, other: `q${index}_other` }));
  const properties = Object.fromEntries(
    questions.flatMap((question, index) => [
      [fields[index]!.field, questionProperty(question)],
      [fields[index]!.other, OTHER_PROPERTY],
    ]),
  );
  return {
    id: gateRpcId(controlRequest.requestId),
    method: 'elicitation/create',
    params: {
      mode: 'form',
      sessionId,
      toolCallId: `tool:${controlRequest.toolUseId}`,
      message: questions.length === 1 ? questions[0]!.question : `The agent has ${questions.length} questions`,
      requestedSchema: { type: 'object', properties },
      _meta: { [NS]: { controlRequest, questionFields: fields } },
    },
  };
}
