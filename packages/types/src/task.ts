/** Names a private task, a Cloud project's task, or a line of Today. */
export type TaskKey = `todo:${string}` | `issue:${string}:${string}` | `today:${string}`;

/** One entry of the list a client kept before the worker stored it on the chat. */
export interface TaskSessionLink {
  taskKey: TaskKey;
  chatId: string;
}

/** Body of `POST /api/task-sessions/import`. Repeating it is safe. At most 500 links. */
export interface ImportTaskSessionsRequest {
  links: TaskSessionLink[];
}

/** `imported` counts the chats that got a task now. A chat that is gone or already has one is passed over. */
export interface ImportTaskSessionsResponse {
  imported: number;
}

/**
 * Why a private task was closed without being completed. Only a `done` task has one, and reopening clears it.
 * `PATCH …/todos/{id}` and `…/move` take it beside `status`; `null` turns the task into a completed one.
 */
export type TodoResolution = 'wont_fix' | 'duplicate' | 'invalid';
