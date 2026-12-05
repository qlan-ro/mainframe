import { createTodosApi } from '@qlan-ro/mainframe-client-core/api/todos';
import * as http from './http';
export type {
  TodoStatus,
  TodoType,
  TodoPriority,
  Todo,
  CreateTodoInput,
  UpdateTodoInput,
  AttachmentMeta,
} from '@qlan-ro/mainframe-client-core/api/todos';

export const {
  listTodos,
  createTodo,
  updateTodo,
  moveTodo,
  deleteTodo,
  startTodoSession,
  listAttachments,
  getAttachment,
  uploadAttachment,
  deleteAttachment,
} = createTodosApi(http);
