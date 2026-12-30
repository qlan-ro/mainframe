import type { BridgeEvent } from '../../../lib/transcript-bridge';
import { projectRules } from '../../../lib/project-rules';
import { activeServer } from '../../../store/servers';
import type { useBridgeRequests } from './bridge-requests';

export type RulesRequest = Extract<BridgeEvent, { type: 'project-rules' }>;

/** The page sends and approves by itself. What a shared project's turns follow comes from here, asked for each time. */
export async function answerRules(
  { id, projectId }: RulesRequest,
  request: ReturnType<typeof useBridgeRequests>['request'],
) {
  const answer = await projectRules(activeServer(), projectId).then(
    (rules) => ({ rules }),
    (error: unknown) => ({ error: error instanceof Error ? error.message : undefined }),
  );
  await request({ type: 'project-rules', id, ...answer });
}
