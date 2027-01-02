import type { TodoResolution } from '@qlan-ro/mainframe-types';
/**
 * Todos plugin REST client.
 *
 * Plugin routes return RAW JSON bodies (NOT the `ApiResponse<T>` envelope) —
 * use `requestPlugin`/`requestPluginNoContent`, not `request`.
 *
 * Base: /api/plugins/todos/todos
 */
import { expectField } from './http';
import type { createHttpClient } from './http';
import type { SessionPlace } from './session-link';

export type TodoStatus = 'open' | 'in_progress' | 'done';
export type TodoType = 'bug' | 'feature' | 'enhancement' | 'documentation' | 'question';
export type TodoPriority = 'low' | 'medium' | 'high' | 'critical';
/** The place in a session that a task was made from. Never published to GitHub. */
export type TodoSource = SessionPlace & { title: string };

export interface Todo {
  id: string;
  number: number;
  project_id: string;
  title: string;
  body: string;
  status: TodoStatus;
  resolution?: TodoResolution | null;
  type: TodoType;
  priority: TodoPriority;
  labels: string[];
  assignees: string[];
  milestone?: string | null;
  dependencies: number[];
  order_index: number;
  created_at: string;
  updated_at: string;
  source?: TodoSource;
}
export interface CreateTodoInput {
  requestId?: string;
  projectId?: string;
  title: string;
  body?: string;
  status?: TodoStatus;
  type?: TodoType;
  priority?: TodoPriority;
  labels?: string[];
  assignees?: string[];
  milestone?: string;
  dependencies?: number[];
  source?: TodoSource;
}
type Editable = Omit<CreateTodoInput, 'requestId' | 'source' | 'projectId'>;
export type UpdateTodoInput = Partial<Editable> & {
  /** The daemon returns 409 if any of these fields changed before the write. */
  expected?: Partial<Pick<Todo, keyof Editable | 'resolution'>>;
  resolution?: TodoResolution | null;
};
export interface AttachmentMeta {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'requestPlugin' | 'requestPluginNoContent'>;

export function createTodosApi(http: Http) {
  // ── Domain types (not exported from @qlan-ro/mainframe-types — defined locally) ──

  // ── URL helper ──

  const base = (port: number): string => `${http.apiBase(port)}/api/plugins/todos/todos`;

  return { ...todoRequests(http, base), ...todoAttachments(http, base) };
}

function todoRequests(http: Http, base: (port: number) => string) {
  // ── API functions ──

  const listTodos = async (port: number, projectId: string): Promise<Todo[]> =>
    expectField<Todo[]>(
      await http.requestPlugin('GET', `${base(port)}?projectId=${encodeURIComponent(projectId)}`),
      'todos',
    );

  const createTodo = async (port: number, input: CreateTodoInput): Promise<Todo> =>
    expectField<Todo>(await http.requestPlugin('POST', base(port), input), 'todo');

  const updateTodo = async (port: number, id: string, input: UpdateTodoInput): Promise<Todo> =>
    expectField<Todo>(await http.requestPlugin('PATCH', `${base(port)}/${encodeURIComponent(id)}`, input), 'todo');

  const moveTodo = async (port: number, id: string, status: TodoStatus): Promise<Todo> =>
    expectField<Todo>(
      await http.requestPlugin('PATCH', `${base(port)}/${encodeURIComponent(id)}/move`, { status }),
      'todo',
    );

  const deleteTodo = (port: number, id: string): Promise<void> =>
    http.requestPluginNoContent('DELETE', `${base(port)}/${encodeURIComponent(id)}`);

  const startTodoSession = (
    port: number,
    id: string,
    projectId: string,
    requestId?: string,
  ): Promise<{ chatId: string; initialMessage: string }> =>
    http.requestPlugin<{ chatId: string; initialMessage: string }>(
      'POST',
      `${base(port)}/${encodeURIComponent(id)}/start-session`,
      { projectId, requestId },
    );

  return { listTodos, createTodo, updateTodo, moveTodo, deleteTodo, startTodoSession };
}

function todoAttachments(http: Http, base: (port: number) => string) {
  const listAttachments = async (port: number, id: string): Promise<AttachmentMeta[]> =>
    expectField<AttachmentMeta[]>(
      await http.requestPlugin('GET', `${base(port)}/${encodeURIComponent(id)}/attachments`),
      'attachments',
    );

  const getAttachment = (
    port: number,
    id: string,
    attachmentId: string,
  ): Promise<{ data: string; meta: AttachmentMeta }> =>
    http.requestPlugin<{ data: string; meta: AttachmentMeta }>(
      'GET',
      `${base(port)}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
    );

  const uploadAttachment = async (
    port: number,
    id: string,
    file: { filename: string; mimeType: string; data: string; sizeBytes: number },
  ): Promise<AttachmentMeta> =>
    expectField<AttachmentMeta>(
      await http.requestPlugin('POST', `${base(port)}/${encodeURIComponent(id)}/attachments`, file),
      'attachment',
    );

  const deleteAttachment = (port: number, id: string, attachmentId: string): Promise<void> =>
    http.requestPluginNoContent(
      'DELETE',
      `${base(port)}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
    );

  return { listAttachments, getAttachment, uploadAttachment, deleteAttachment };
}
