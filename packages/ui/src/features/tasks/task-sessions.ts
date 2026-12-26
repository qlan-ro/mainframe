import { createContext, useContext } from 'react';
import type { TaskKey } from '@qlan-ro/mainframe-types';

export const TaskSessions = createContext<ReadonlyMap<TaskKey, string[]>>(new Map());
export function useTaskSessions(id: string) {
  const key: TaskKey = id.startsWith('issue:') || id.startsWith('today:') ? (id as TaskKey) : `todo:${id}`;
  return useContext(TaskSessions).get(key);
}
