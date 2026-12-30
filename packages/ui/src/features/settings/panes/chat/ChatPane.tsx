import { useUiPrefs } from '@/store/ui-prefs';
import { alternateEnterLabel } from '@/features/chat/composer/send/delivery-hint';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { PickerRow } from '../shared/PickerRow';
import { ToggleRow } from '../shared/ToggleRow';
import { LinkSettings } from '../general/LinkSettings';

function Steps() {
  const running = useUiPrefs((s) => s.showRunningSteps);
  const finished = useUiPrefs((s) => s.finishedWork);
  return (
    <PickerRow
      label="Show the agent’s steps"
      prefix="settings-chat-steps"
      current={finished === 'open' ? 'always' : running ? 'running' : 'click'}
      options={[
        { id: 'click', label: 'On click', description: 'Open a turn to see its steps.' },
        { id: 'running', label: 'While running', description: 'Fold the steps when the turn ends.' },
        { id: 'always', label: 'Always', description: 'Keep steps open after the turn ends.' },
      ]}
      onSelect={(value) =>
        useUiPrefs.setState({ showRunningSteps: value !== 'click', finishedWork: value === 'always' ? 'open' : 'fold' })
      }
    />
  );
}

function Previews() {
  const chips = useUiPrefs((s) => s.chipComposer);
  const files = useUiPrefs((s) => s.showMentionedFiles);
  const scroll = useUiPrefs((s) => s.transcriptScroller);
  const prefs = useUiPrefs.getState();
  return (
    <section className="pt-10 [&:not(:has(button))]:hidden">
      <h3 className="text-label font-medium text-muted-foreground">Previews</h3>
      <p className="mt-0.5 text-meta text-muted-foreground">
        Still being tried out. Each one is off until you turn it on.
      </p>
      <ToggleRow
        label="Mentions and commands as chips"
        description="Backspace removes a whole mention or command."
        checked={chips}
        onChange={prefs.setChipComposer}
        testId="settings-chat-chip-composer"
      />
      <ToggleRow
        label="Show files in the chat"
        description="Preview images and HTML pages below replies."
        checked={files}
        onChange={prefs.setShowMentionedFiles}
        testId="settings-chat-show-mentioned-files"
      />
      <ToggleRow
        label="New chat scrolling"
        description="Try it if the chat jumps while you read."
        checked={scroll === 'shadcn'}
        onChange={(on) => prefs.setTranscriptScroller(on ? 'shadcn' : 'plain')}
        testId="settings-chat-scroller"
      />
    </section>
  );
}

export function ChatPane() {
  const enter = useUiPrefs((s) => s.enterWhileRunning);
  const turns = useUiPrefs((s) => s.historyTurns);
  const alternate = alternateEnterLabel(isMacPlatform());
  return (
    <div data-testid="settings-pane-chat" className="flex flex-col">
      <PickerRow
        label="Enter while running"
        prefix="settings-chat-enter-running"
        current={enter}
        options={[
          {
            id: 'queue',
            label: 'When the agent finishes',
            description: 'Wait for the agent to finish. ' + alternate + ' adds to the running turn.',
          },
          {
            id: 'steer',
            label: 'Send now',
            description: 'Goes to the agent right away. ' + alternate + ' waits instead.',
          },
        ]}
        onSelect={useUiPrefs.getState().setEnterWhileRunning}
      />
      <PickerRow
        label="Turns to load at a time"
        prefix="settings-chat-history-turns"
        current={String(turns)}
        description="How much history to load when you open a session."
        options={[...new Set([2, 5, 10, 20, 30, 50, turns])]
          .sort((a, b) => a - b)
          .map((n) => ({ id: String(n), label: `${n} turns` }))}
        onSelect={(v) => useUiPrefs.getState().setHistoryTurns(Number(v))}
      />
      <Steps />
      <LinkSettings />
      <Previews />
    </div>
  );
}
