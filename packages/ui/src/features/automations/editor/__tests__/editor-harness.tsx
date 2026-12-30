import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { useProjects } from '@/features/sessions/use-projects';
import type { AutomationCreateInput, AutomationStep, AutomationSummary, AutomationTrigger } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationEditor } from '../AutomationEditor';
import { action } from './recipe-harness';

const ALPHA = { id: 'alpha', name: 'Alpha' };
export const BETA = { id: 'beta', name: 'Beta' };
export const CATALOG = [
  { ...action('list_items', 'List items'), outputs: [{ name: 'items', type: 'list' as const }] },
  action('run_command', 'Run command'),
  action('files.read', 'Read a file'),
];

/** Opens the editor on `steps` already saved in project Beta, or on a blank automation when given none. */
export function open(
  steps?: AutomationStep[],
  {
    projects = [ALPHA, BETA],
    projectId = 'beta' as string | null,
    triggers = [] as AutomationTrigger[],
    failure = undefined as { key: string; failure: { reason: string; at: number } } | undefined,
    rejection = undefined as unknown,
  } = {},
) {
  vi.mocked(useProjects).mockReturnValue({ projects, listed: true } as never);
  const sent: AutomationCreateInput[] = [];
  const store = async (input: AutomationCreateInput) => {
    if (rejection) throw rejection;
    sent.push(input);
    return { ...automation, ...input, projectId: input.projectId ?? null };
  };
  const automation: AutomationSummary = {
    id: 'auto-1',
    name: 'Daily standup',
    scope: projectId ? 'project' : 'global',
    projectId,
    enabled: true,
    definition: { triggers, steps: steps ?? [] },
    createdAt: 0,
    updatedAt: 0,
  };
  useAutomationsStore.setState({
    libraries: { all: { ...EMPTY_LIBRARY, definitions: [automation] } },
    gateway: createFakeGateway({ createAutomation: store, updateAutomation: async (_id, input) => store(input) }),
  });
  useAutomationsNav.setState({
    editorTarget: steps ? { mode: 'edit', automationId: automation.id, focus: failure } : { mode: 'new' },
  });
  render(<AutomationEditor />);
  return sent;
}
