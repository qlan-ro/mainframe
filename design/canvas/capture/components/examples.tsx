import { createRoot } from 'react-dom/client';
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { mfToast } from '@/lib/toast';
import { RequestGroupBody, RequestToastBody, type RequestToast } from '@/features/request-toasts/RequestToastBody';
import { AgentMessageCard } from '@/features/chat/messages/AgentMessageCard';
import { SystemMessage } from '@/features/chat/messages/SystemMessage';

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
  ['dropped', 'Your queued message to the release chat was not delivered.'],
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

function request(
  title: string,
  description: string,
  buttons: string[],
  kind: RequestToast['kind'] = 'gate',
): RequestToast {
  return {
    kind,
    key: title,
    title,
    description,
    chatId: 'example',
    session: 'Release notes',
    time: time.valueOf(),
    actions: buttons.map((label) => ({ id: label.toLowerCase().replaceAll(' ', '-'), label, run: () => {} })),
  };
}
function notifications() {
  const requests = [
    request(
      'New worktree',
      'Switch to audit/imports? History carries over.',
      ['Switch session', 'Stay here'],
      'worktree',
    ),
    request('User Question', 'Which format should I use?', ['CSV', 'JSON', 'Open session']),
    request('Tool Request', 'Bash · pnpm test', ['Allow once', 'Deny', 'Open session']),
  ];
  if (variant === 'group') {
    mfToast.request({
      id: 'group',
      title: 'Release notes',
      tone: 'warning',
      body: <RequestGroupBody requests={requests} claimFocus={() => false} />,
    });
  } else {
    for (const row of requests)
      mfToast.request({
        id: row.key,
        tone: row.kind === 'gate' ? 'warning' : 'info',
        title: row.title + ' · ' + row.session,
        body: <RequestToastBody request={row} />,
      });
  }
}
const root = createRoot(document.getElementById('root')!);
if (variant === 'group' || variant === 'toasts') {
  root.render(<Toaster expand />);
  window.setTimeout(notifications, 250);
} else root.render(<Transcript />);
