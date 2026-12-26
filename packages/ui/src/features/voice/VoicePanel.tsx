import { Hint } from '@/components/ui/hint';
import { FadeLabel } from '@/components/ui/fade-label';
import { useInputLevel } from './platform/input-level';
import { useEffect, useRef, type RefObject } from 'react';

import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { Button } from '@/components/ui/button';

import { applyFix, FIX_LABELS, retryVoice } from './voice-actions';
import { useVoiceSnapshot, useVoiceUi } from './voice-session';
import { UnconfirmedWords } from './UnconfirmedWords';
import { useNoSound, useVoiceView } from './use-voice-view';
import { useVoiceTime } from './use-voice-time';
import { VoiceControls } from './VoiceControls';
import { VoiceStateIcon } from './VoiceStateIcon';
import type { VoiceView } from './voice-view';

/** Waits a frame, as a chat that opens focuses its message box first, and stays away once the person typed or clicked. */
function focusUnlessUsed(panel: RefObject<HTMLElement | null>): void {
  const used = new AbortController();
  const frame = requestAnimationFrame(() => {
    used.abort();
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
  });
  for (const input of ['keydown', 'pointerdown'])
    window.addEventListener(input, () => cancelAnimationFrame(frame), {
      capture: true,
      once: true,
      signal: used.signal,
    });
}

function VoiceDetail({ view }: { view: VoiceView }) {
  return (
    <p data-testid="voice-detail" role={view.tone === 'fail' ? 'alert' : undefined} className="min-w-0">
      {view.detail}
    </p>
  );
}

function VoiceUsage() {
  const { time, cost } = useVoiceTime();
  return (
    <Hint label="Voice time and its estimated cost">
      <span data-testid="voice-usage" className="shrink-0 text-sm tabular-nums">
        {time} · about {cost}
      </span>
    </Hint>
  );
}

function VoiceRemedies({ view }: { view: VoiceView }) {
  const { fix, retry } = view;
  if (!fix && !retry) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {fix && (
        <Button size="xs" variant="outline" data-testid={`voice-fix-${fix}`} onClick={() => applyFix(fix)}>
          {FIX_LABELS[fix]}
        </Button>
      )}
      {retry && (
        <Button size="xs" variant="outline" data-testid="voice-retry" onClick={() => retryVoice(retry)}>
          {view.tone === 'muted' ? 'Continue' : 'Try again'}
        </Button>
      )}
    </div>
  );
}

/** While something on screen shows the voice session, the bar does not. */
export function useStandsForBar(on = true) {
  useEffect(() => {
    if (!on) return;
    useVoiceUi.setState((s) => ({ panels: s.panels + 1 }));
    return () => useVoiceUi.setState((s) => ({ panels: s.panels - 1 }));
  }, [on]);
}

function usePanelPresence(name: string) {
  const panel = useRef<HTMLElement>(null);
  const focus = useVoiceUi((s) => s.focus);
  // A session gets its title after its first message; the bar shows the last one seen here.
  useEffect(() => {
    useVoiceUi.setState(({ subject }) => (subject ? { subject: { ...subject, name } } : {}));
  }, [name]);
  useStandsForBar();
  useEffect(() => {
    if (focus !== 'panel') return;
    useVoiceUi.setState({ focus: null });
    focusUnlessUsed(panel);
  }, [focus]);
  return panel;
}

/** The voice session of the chat on screen, at the top of its message box. */
export function VoicePanel({ name, inline = false }: { name: string; inline?: boolean }) {
  const snapshot = useVoiceSnapshot();
  const view = useVoiceView(snapshot);

  const panel = usePanelPresence(name);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={`Voice with ${name}`}
      data-testid="voice-panel"
      data-phase={snapshot.phase}
      className="mb-2 flex flex-col gap-1.5 py-1 text-meta text-muted-foreground focus-visible:focus-line-inset"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <VoiceStateIcon snapshot={snapshot} tone={view.tone} />
        <FadeLabel role="status" data-testid="voice-state" className="text-sm text-foreground">
          {view.label}
        </FadeLabel>
        <VoiceUsage />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <VoiceControls snapshot={snapshot} />
        </div>
      </div>
      <NoSound snapshot={snapshot} />
      {view.detail ? <VoiceDetail view={view} /> : !inline && <VoiceWords />}
      {snapshot.audience && (
        <p data-testid="voice-audience" className="wrap-anywhere">
          {snapshot.audience.readers} can read what you send.
        </p>
      )}
      <VoiceRemedies view={view} />
      <UnconfirmedWords snapshot={snapshot} />
    </section>
  );
}

/** The newest spoken words, in one line. */
export function VoiceWords() {
  const caption = useVoiceUi((s) => s.caption);
  return (
    <FadeLabel fadeStart data-testid="voice-caption" className="min-h-5">
      {caption && (
        <>
          <span className="sr-only">{caption.who === 'you' ? 'You' : 'Voice'} </span>
          {caption.text.replace(/\s+/g, ' ').trim()}
        </>
      )}
    </FadeLabel>
  );
}

/** The wrong microphone looks like a quiet person, so this names the one in use. */
function NoSound({ snapshot }: { snapshot: VoiceSnapshot }) {
  const name = useInputLevel((s) => s.reading?.name);
  if (!useNoSound(snapshot)) return null;
  return (
    <>
      <p data-testid="voice-no-sound" className="wrap-anywhere">
        {snapshot.mode === 'exact' ? `Recording, but nothing comes from ${name}.` : `Nothing comes from ${name}.`}
      </p>
      <Button
        data-testid="voice-open-microphone-settings"
        size="xs"
        variant="outline"
        className="self-start"
        onClick={() => applyFix('microphone')}
      >
        Open System Settings
      </Button>
    </>
  );
}
