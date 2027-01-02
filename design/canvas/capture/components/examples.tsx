import { createRoot } from 'react-dom/client';
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import AppToaster from '@/app/AppToaster';
import { permissionToasts, useRequestToastSync, worktreeToasts } from '@/features/request-toasts/RequestToasts';
import { AgentMessageCard } from '@/features/chat/messages/AgentMessageCard';
import { SystemMessage } from '@/features/chat/messages/SystemMessage';

import { SECOND_MAC, SecondMac } from './second-mac.tsx';

const variant = location.hash.slice(1);
const time = new Date('2026-11-11T10:44:00Z');

function item(id: string, text: string, mainframe: object = {}): ThreadMessage {
  return {
    role: 'system',
    id,
    createdAt: time,
    content: [{ type: 'text', text }],
    metadata: { custom: { mainframe } },
  };
}
const messages = [
  item('compact', 'Context compacted', { isCompacted: true }),
  item('idle', 'Compacted while idle', { compaction: { origin: 'idle', beforeTokens: 197000, afterTokens: 19000 } }),
  item('switch', 'Changed provider', {
    providerSwitch: {
      kind: 'provider_switch',
      segmentId: 'next',
      fromAdapterName: 'Claude',
      fromAdapterId: 'claude',
      toAdapterName: 'Codex',
      toAdapterId: 'codex',
      previous: { turnCount: 3, totalTokensInput: 12000 },
      resumed: false,
    },
  }),
  item('instruction', 'Project instructions loaded'),
  item('command', 'Unknown command: /example'),
  item('segment-load-error-previous', 'Request timed out.'),
];
const prompts = [
  ['launch', 'Use the release checklist as a starting point.'],
  ['task', 'Review the release notes for the next build.'],
  ['send', 'Check that the upgrade steps cover the previous stable release.'],
  ['task', 'Report the accessibility issues in the onboarding flow. '.repeat(24)],
  ['dropped', 'Your queued message to release was not delivered.'],
] as const;
function Transcript() {
  const runtime = useExternalStoreRuntime({ messages, onNew: async () => {} });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TooltipProvider>
        <ThreadPrimitive.Root>
          <div data-testid="examples" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {variant === 'markers' ? (
              <ThreadPrimitive.Messages components={{ Message: SystemMessage }} />
            ) : (
              prompts.map(([kind, body], i) => (
                <AgentMessageCard
                  key={i}
                  messageId={String(i)}
                  parsed={{ type: 'agent-message', message: { kind, fromChatId: 'release', body } }}
                />
              ))
            )}
          </div>
        </ThreadPrimitive.Root>
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

function requests(grouped: boolean) {
  const chatId = 'release';
  const session = 'Release notes';
  const detectedAt = time.valueOf();
  const worktreePath = 'audit/imports';
  const offers = worktreeToasts(
    { [worktreePath]: { chatId, branchName: worktreePath, worktreePath, detectedAt } },
    {
      chatId,
      session,
      busy: false,
      restarting: null,
      controller: { acceptWorktreeOffer: async () => {}, dismissWorktreeOffer: async () => {} },
    },
  );
  const gates: { toolName: string; input: Record<string, unknown> }[] = [
    {
      toolName: 'AskUserQuestion',
      input: {
        questions: [{ question: 'Which format should I use?', options: [{ label: 'CSV' }, { label: 'JSON' }] }],
      },
    },
    { toolName: 'Bash', input: { command: 'pnpm test' } },
  ];
  if (grouped) gates.push({ toolName: 'ExitPlanMode', input: {} });
  const permissions = permissionToasts(
    gates.map(({ toolName, input }, index) => {
      const requestId = 'request-' + index;
      return {
        requestId,
        askedAt: detectedAt + index + 1,
        request: { requestId, toolUseId: requestId, toolName, input, suggestions: [] },
        options: [
          { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
        ],
      };
    }),
    chatId,
    session,
    { tool: true, question: true, plan: true },
    async () => {},
  );
  return [...offers, ...permissions];
}

function Notifications() {
  useRequestToastSync(requests(variant === 'group'));
  return <AppToaster />;
}

const root = createRoot(document.getElementById('root')!);
function Example() {
  if (SECOND_MAC.includes(variant)) return <SecondMac variant={variant} />;
  return variant === 'group' || variant === 'toasts' ? <Notifications /> : <Transcript />;
}
root.render(<Example />);
