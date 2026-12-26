import { Hint } from '@/components/ui/hint';
import { FadeLabel } from '@/components/ui/fade-label';
import { useInputLevel } from './platform/input-level';
import { useEffect, useRef, useState, type RefObject } from 'react';

import type { CaptionPiece } from '@qlan-ro/mainframe-client-core/voice/captions';
import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { Button } from '@/components/ui/button';

import { applyFix, FIX_LABELS, retryVoice } from './voice-actions';
import { useVoiceSnapshot, useVoiceUi, voiceEngine } from './voice-session';
import { UnconfirmedWords } from './UnconfirmedWords';
import { useNoSound, useVoiceView } from './use-voice-view';
import { VoiceControls } from './VoiceControls';
import { VoiceStateIcon } from './VoiceStateIcon';
import type { VoiceView } from './voice-view';

const CAPTION_CHARS = 160;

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

/** The end of a caption: the newest words are the ones to read. */
function tail(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= CAPTION_CHARS) return line;
  return `…${line.slice(-CAPTION_CHARS).replace(/^\S*\s/, '')}`;
}

function VoiceDetail({ view, caption }: { view: VoiceView; caption: CaptionPiece | null }) {
  if (view.detail) {
    return (
      <p data-testid="voice-detail" role={view.tone === 'fail' ? 'alert' : undefined} className="min-w-0 flex-1">
        {view.detail}
      </p>
    );
  }
  return (
    <p data-testid="voice-caption" className="min-w-0 flex-1 wrap-anywhere">
      {caption && (
        <>
          <span className="font-medium text-foreground">{caption.who === 'you' ? 'You' : 'Voice'}</span>{' '}
          {tail(caption.text)}
        </>
      )}
    </p>
  );
}

function VoiceUsage() {
  const [usage, setUsage] = useState(() => voiceEngine.usage());
  useEffect(() => {
    const timer = setInterval(() => setUsage(voiceEngine.usage()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor(usage.elapsedMs / 1_000);

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <Hint label="Voice time and its estimated cost">
      <span data-testid="voice-usage" className="shrink-0 tabular-nums">
        {time} · about ${usage.estimatedCostUsd.toFixed(2)}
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

function usePanelPresence(name: string) {
  const panel = useRef<HTMLElement>(null);
  const focus = useVoiceUi((s) => s.focus);
  // A session gets its title after its first message; the bar shows the last one seen here.
  useEffect(() => {
    useVoiceUi.setState(({ subject }) => (subject ? { subject: { ...subject, name } } : {}));
  }, [name]);
  useEffect(() => {
    useVoiceUi.setState((s) => ({ panels: s.panels + 1 }));
    return () => useVoiceUi.setState((s) => ({ panels: s.panels - 1 }));
  }, []);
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
        <FadeLabel role="status" data-testid="voice-state" className="flex-1 text-sm text-foreground">
          {view.label}
        </FadeLabel>
        <div className="flex shrink-0 items-center gap-1 @max-[400px]/composer:ml-auto">
          <VoiceControls snapshot={snapshot} />
        </div>
      </div>
      <NoSound snapshot={snapshot} />
      {inline ? view.detail && <VoiceDetail view={view} caption={null} /> : <VoiceWords />}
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

export function VoiceWords({ field = false }: { field?: boolean }) {
  const view = useVoiceView(useVoiceSnapshot());
  const caption = useVoiceUi((s) => s.caption);
  if (field && view.detail) return <VoiceUsage />;
  return (
    <div className="flex min-h-5 items-end gap-3">
      <VoiceDetail view={view} caption={caption} />
      <VoiceUsage />
    </div>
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
