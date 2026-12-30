import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { embedCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { ProjectContext } from '@qlan-ro/mainframe-types';
import type { z } from 'zod';
import type { Origin } from '@/features/projects/placement/placement-store';
import { post } from './native-bridge';

export type RulesAnswer = Extract<z.output<typeof embedCommand>, { type: 'project-rules' }>;

const ANSWER_MS = 30_000;
const UNREAD = 'Couldn’t load the project instructions. Reconnect and try again.';
const waiting = new Map<string, (answer: Pick<RulesAnswer, 'rules' | 'error'>) => void>();

/** What the project's turns follow, as the phone reads it from Cloud right now. */
export function askHostForRules([place]: Origin[]): Promise<ProjectContext> {
  // Never reused: an answer meant for the page before a reload can still arrive.
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const settle = ({ rules, error }: Pick<RulesAnswer, 'rules' | 'error'>) => {
      clearTimeout(timer);
      waiting.delete(id);
      if (rules) resolve(rules);
      else reject(new NotSentError(error ?? UNREAD));
    };
    const timer = setTimeout(() => settle({}), ANSWER_MS);
    waiting.set(id, settle);
    post({ type: 'project-rules', id, projectId: place!.projectId });
  });
}

export const receiveRules = (answer: RulesAnswer) => waiting.get(answer.id)?.(answer);
