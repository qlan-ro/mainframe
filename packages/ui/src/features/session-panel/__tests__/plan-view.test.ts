import { describe, expect, it } from 'vitest';
import type { TodoItem } from '@qlan-ro/mainframe-types';
import { todosToPlan } from '../plan-view';

const todo = (content: string, status: TodoItem['status'], activeForm = ''): TodoItem => ({
  content,
  status,
  activeForm,
});

describe('todosToPlan', () => {
  it('keeps each step its own state when they finish out of order', () => {
    const plan = todosToPlan([todo('One', 'in_progress'), todo('Two', 'completed'), todo('Three', 'pending')]);
    expect(plan.steps.map((step) => step.state)).toEqual(['running', 'done', 'todo']);
    expect(plan.done).toBe(1);
  });

  it('falls back to the content when a step in progress has no activeForm', () => {
    expect(todosToPlan([todo('Write the tests', 'in_progress')]).steps[0]?.text).toBe('Write the tests');
  });
});
