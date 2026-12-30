import { lazy, Suspense, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { AgentPageBar, OpenAgentPage, type AgentPageFacts, type AgentPageTarget } from '@/features/chat/agent-pages';
import { PageSurface } from '@/features/chat/PageSurface';
import { CenteredState } from '@/features/shared/CenteredState';

const SubagentTabBody = lazy(() =>
  import('@/features/workspace-chat/SubagentTabBody').then((module) => ({ default: module.SubagentTabBody })),
);
const WorkflowAgentTabBody = lazy(() =>
  import('@/features/workspace-chat/WorkflowAgentTabBody').then((module) => ({ default: module.WorkflowAgentTabBody })),
);

function AgentPage({ target, dismiss }: { target: AgentPageTarget; dismiss: () => void }) {
  const [facts, setFacts] = useState<AgentPageFacts>({ title: target.title });
  const tab = { active: true, tabId: 'agent-page' };
  return (
    <Dialog open onOpenChange={(open) => !open && dismiss()}>
      <PageSurface page={{ kind: 'agent', ...facts, dismiss }} testId="embed-agent">
        <AgentPageBar value={setFacts}>
          <Suspense fallback={<CenteredState state="loading" message="Loading the agent…" onRetry={null} />}>
            {'taskId' in target ? (
              <WorkflowAgentTabBody {...tab} {...target} />
            ) : (
              <SubagentTabBody {...tab} {...target} />
            )}
          </Suspense>
        </AgentPageBar>
      </PageSurface>
    </Dialog>
  );
}

/** The agents of the transcript, and of an agent's own page, open one over the other. */
export function EmbedAgents({ children }: { children: ReactNode }) {
  const [pages, setPages] = useState<readonly { id: number; target: AgentPageTarget }[]>([]);
  const opened = useRef(0);
  const [open] = useState(() => (target: AgentPageTarget) => {
    const id = ++opened.current;
    setPages((shown) => [...shown, { id, target }]);
  });
  return (
    <OpenAgentPage value={open}>
      {children}
      {pages.map(({ id, target }) => (
        <AgentPage
          key={id}
          target={target}
          dismiss={() => setPages((shown) => shown.filter((page) => page.id !== id))}
        />
      ))}
    </OpenAgentPage>
  );
}
