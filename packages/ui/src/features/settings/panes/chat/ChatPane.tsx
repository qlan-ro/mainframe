import { useId, useState } from 'react';
import {
  HISTORY_TURNS_MAX,
  HISTORY_TURNS_MIN,
  clampHistoryTurns,
  useUiPrefs,
  type EnterWhileRunning,
  type TranscriptScroller,
} from '@/store/ui-prefs';
import { useSettingsStore } from '@/store/settings';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { alternateEnterLabel } from '@/features/chat/composer/send/delivery-hint';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { PickerRow } from '../general/AppearanceControls';
import { GeneralToggle } from '../shared/GeneralToggle';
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
    <div className="flex items-center justify-between gap-4 px-0.5 py-3">
      <div className="min-w-0 flex-1">
        <Label htmlFor={id} className="text-sm text-foreground">
          Turns to load at a time
        </Label>
        <p id={`${id}-description`} className="mt-0.5 text-xs text-muted-foreground">
          A chat opens on its last {turns} turns, and each older page adds as many. Whole turns only, from{' '}
          {HISTORY_TURNS_MIN} to {HISTORY_TURNS_MAX}. A change applies to the next chat you open or page you load.
        </p>
      </div>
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
    </div>
  );
}

function HtmlPreviewsRow({ port }: { port: number }) {
  const checked = useSettingsStore((s) => s.general.autoHtmlPreviews);
  return (
    <GeneralToggle
      port={port}
      label="Show HTML files in the chat (preview)"
      description="HTML files an agent writes or links appear in the chat, and draw while they are written. When off, click a file to open it. Applies to every device on this daemon."
      checked={checked}
      patch={(autoHtmlPreviews) => ({ autoHtmlPreviews })}
      testId="settings-chat-auto-html-previews"
    />
  );
}

export function ChatPane({ port }: { port: number }) {
  const enter = useUiPrefs((s) => s.enterWhileRunning);
  const setEnter = useUiPrefs((s) => s.setEnterWhileRunning);
  const chips = useUiPrefs((s) => s.chipComposer);
  const setChips = useUiPrefs((s) => s.setChipComposer);
  const showRunningSteps = useUiPrefs((s) => s.showRunningSteps);
  const setShowRunningSteps = useUiPrefs((s) => s.setShowRunningSteps);
  const scroller = useUiPrefs((s) => s.transcriptScroller);
  const setScroller = useUiPrefs((s) => s.setTranscriptScroller);
  return (
    <div data-testid="settings-pane-chat" className="flex flex-col">
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-foreground">Composer</h3>
        <PickerRow
          label="Enter while running"
          options={ENTER_OPTIONS}
          current={enter}
          prefix="settings-chat-enter-running"
          onSelect={setEnter}
        />
        <p className="text-xs text-muted-foreground">{enterHelp(enter, alternateEnterLabel(isMacPlatform()))}</p>
        <ToggleRow
          label="Mentions and commands as chips (preview)"
          description="A picked file, command or session becomes one chip. The caret steps over it and Backspace deletes it whole. The text sent to the agent does not change."
          checked={chips}
          onChange={setChips}
          testId="settings-chat-chip-composer"
        />
      </section>
      <section className="mt-6 flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-foreground">Transcript</h3>
        <HistoryTurnsRow />
        <ToggleRow
          label="Show steps while a turn runs"
          checked={showRunningSteps}
          onChange={setShowRunningSteps}
          testId="settings-chat-show-running-steps"
        />
        <HtmlPreviewsRow port={port} />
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
