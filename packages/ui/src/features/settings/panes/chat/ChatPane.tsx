import { LinkSettings } from '../general/LinkSettings';
import { useId, useState } from 'react';
import {
  HISTORY_TURNS_MAX,
  HISTORY_TURNS_MIN,
  clampHistoryTurns,
  useUiPrefs,
  type EnterWhileRunning,
  type TranscriptScroller,
} from '@/store/ui-prefs';
import { Input } from '@/components/ui/input';
import { alternateEnterLabel } from '@/features/chat/composer/send/delivery-hint';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { PickerRow } from '../shared/PickerRow';
import { SettingRow } from '../shared/SettingRow';
import { ToggleRow } from '../shared/ToggleRow';

const ENTER_OPTIONS: { id: EnterWhileRunning; label: string }[] = [
  { id: 'queue', label: 'Queue' },
  { id: 'steer', label: 'Steer' },
];

const SCROLLERS: { id: TranscriptScroller; label: string }[] = [
  { id: 'plain', label: 'Plain transcript list' },
  { id: 'shadcn', label: 'shadcn Message Scroller' },
];

function enterHelp(mode: EnterWhileRunning, alternate: string): string {
  return mode === 'queue'
    ? `Enter sends when the agent finishes. ${alternate} adds the message to the running turn instead.`
    : `Enter adds the message to the running turn without stopping it. ${alternate} sends it when the agent finishes instead.`;
}

function HistoryTurnsRow() {
  const id = useId();
  const turns = useUiPrefs((s) => s.historyTurns);
  const setTurns = useUiPrefs((s) => s.setHistoryTurns);
  // What the field holds while it is being typed in; null shows the saved count.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) setTurns(clampHistoryTurns(draft.trim() === '' ? turns : Number(draft)));
    setDraft(null);
  };
  return (
    <SettingRow
      label="Turns to load at a time"
      htmlFor={id}
      descriptionId={`${id}-description`}
      description={`A chat opens on its last ${turns} turns, and each older page adds as many. Whole turns only, from ${HISTORY_TURNS_MIN} to ${HISTORY_TURNS_MAX}. A change applies to the next chat you open or page you load.`}
    >
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={HISTORY_TURNS_MIN}
        max={HISTORY_TURNS_MAX}
        step={1}
        value={draft ?? String(turns)}
        aria-describedby={`${id}-description`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className="w-20 flex-none"
        data-testid="settings-chat-history-turns"
      />
    </SettingRow>
  );
}

export function ChatPane() {
  const enter = useUiPrefs((s) => s.enterWhileRunning);
  const setEnter = useUiPrefs((s) => s.setEnterWhileRunning);
  const chips = useUiPrefs((s) => s.chipComposer);
  const setChips = useUiPrefs((s) => s.setChipComposer);
  const showRunningSteps = useUiPrefs((s) => s.showRunningSteps);
  const setShowRunningSteps = useUiPrefs((s) => s.setShowRunningSteps);
  const showMentionedFiles = useUiPrefs((s) => s.showMentionedFiles);
  const setShowMentionedFiles = useUiPrefs((s) => s.setShowMentionedFiles);
  const scroller = useUiPrefs((s) => s.transcriptScroller);
  const setScroller = useUiPrefs((s) => s.setTranscriptScroller);
  return (
    <div data-testid="settings-pane-chat" className="flex flex-col">
      <section className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-foreground">Composer</h3>
        <PickerRow
          label="Enter while running"
          description={enterHelp(enter, alternateEnterLabel(isMacPlatform()))}
          options={ENTER_OPTIONS}
          current={enter}
          prefix="settings-chat-enter-running"
          onSelect={setEnter}
        />
        <ToggleRow
          label="Mentions and commands as chips (preview)"
          description="A picked file, command or session becomes one chip. The caret steps over it and Backspace deletes it whole. The text sent to the agent does not change."
          checked={chips}
          onChange={setChips}
          testId="settings-chat-chip-composer"
        />
      </section>
      <section className="mt-6 flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-foreground">Transcript</h3>
        <LinkSettings />
        <HistoryTurnsRow />
        <ToggleRow
          label="Show steps while a turn runs"
          checked={showRunningSteps}
          onChange={setShowRunningSteps}
          testId="settings-chat-show-running-steps"
        />
        <ToggleRow
          label="Show files in the chat (preview)"
          description="The HTML pages and images a reply mentions appear under it. When off, click a file's path to open it."
          checked={showMentionedFiles}
          onChange={setShowMentionedFiles}
          testId="settings-chat-show-mentioned-files"
        />
        <PickerRow
          label="Transcript scroller"
          options={SCROLLERS}
          current={scroller}
          onSelect={setScroller}
          prefix="settings-chat-scroller"
        />
      </section>
    </div>
  );
}
