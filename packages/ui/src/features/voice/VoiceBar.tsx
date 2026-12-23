import { Button } from '@/components/ui/button';
import { openSessionById } from '@/lib/session-nav';
import { useUiPrefs } from '@/store/ui-prefs';
import { MuteButton } from './VoiceControls';
import { UnconfirmedWords } from './UnconfirmedWords';
import { endVoice, useVoiceSnapshot, useVoiceUi } from './voice-session';
import { useVoiceView } from './use-voice-view';
import { VoiceStateIcon } from './VoiceStateIcon';

/** Voice while its chat is off screen. It takes its own row, since a web preview would cover anything floating. */
export function VoiceBar() {
  const snapshot = useVoiceSnapshot();
  const view = useVoiceView(snapshot);
  const subject = useVoiceUi((s) => s.subject);
  const shown = useVoiceUi((s) => s.panels > 0);
  const on = snapshot.phase !== 'off';
  if (shown || !subject || (!on && snapshot.unconfirmed.length === 0)) return null;
  const open = () => {
    useVoiceUi.setState({ focus: 'panel' });
    // Opening the session that is current already changes nothing, so the view comes back here.
    useUiPrefs.getState().setSidebarView('chats');
    openSessionById(subject.controller.getDaemonId());
  };
  return (
    <section
      aria-label={`Voice with ${subject.name}`}
      data-testid="voice-bar"
      data-phase={snapshot.phase}
      className="flex shrink-0 justify-center px-3 pb-2"
    >
      <div className="flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-card py-1 pr-1.5 pl-3 shadow-card">
        {on ? (
          <>
            <button
              type="button"
              data-testid="voice-bar-open"
              title={view.detail ?? undefined}
              onClick={open}
              className="flex min-w-0 items-center gap-2 rounded-full pr-1.5 text-sm hover:text-foreground focus-visible:focus-line"
            >
              <VoiceStateIcon phase={snapshot.phase} tone={view.tone} />
              <span className="min-w-0 truncate font-medium">{subject.name}</span>
              <span role="status" className="shrink-0 text-muted-foreground">
                {view.label}
              </span>
            </button>
            <MuteButton snapshot={snapshot} testId="voice-bar-mute" />
            <Button
              size="xs"
              variant="outline"
              data-testid="voice-bar-end"
              className="rounded-full"
              onClick={() => void endVoice()}
            >
              End
            </Button>
          </>
        ) : (
          <UnconfirmedWords snapshot={snapshot} />
        )}
      </div>
    </section>
  );
}
