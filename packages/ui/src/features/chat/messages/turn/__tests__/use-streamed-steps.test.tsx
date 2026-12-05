/**
 * The steps a live-preview card's row drew (todo #467) are held only until a
 * loaded page holds them as drawn; then the history store owns them.
 */
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useStreamedSteps } from '../use-streamed-steps';

function step(id: string, text = id): TranscriptMessage {
  return {
    id,
    role: 'assistant',
    createdAt: new Date(0),
    metadata: { custom: {} },
    content: [{ type: 'text', text, providerMetadata: { mainframe: { itemId: id } } }],
    status: { type: 'complete', reason: 'stop' },
  } as unknown as TranscriptMessage;
}

interface Props {
  live: readonly TranscriptMessage[];
  saved?: readonly TranscriptMessage[];
}

function mount() {
  return renderHook(
    ({ live, saved }: Props) => useStreamedSteps(true, live, 'agent:prompt', saved)?.map(({ id }) => id),
    { initialProps: { live: [step('s1'), step('s2')] } as Props },
  );
}

it('keeps a step that left the row until a page holds it as drawn, then lets it go', () => {
  const view = mount();
  view.rerender({ live: [step('s2'), step('s3')] });
  expect(view.result.current).toEqual(['s1', 's2', 's3']);

  const saved = [step('s1'), step('s2')];
  view.rerender({ live: [step('s2'), step('s3')], saved });
  view.rerender({ live: [step('s3'), step('s4')], saved });
  expect(view.result.current).toEqual(['s3', 's4']);
});

it('keeps a step whose page copy is older than the one the row drew', () => {
  const view = mount();
  view.rerender({ live: [step('s2'), step('s3')] });
  const saved = [step('s1', 's1 half'), step('s2')];
  view.rerender({ live: [step('s2'), step('s3')], saved });
  view.rerender({ live: [step('s3'), step('s4')], saved });
  expect(view.result.current).toEqual(['s1', 's3', 's4']);
});

it('places a step the page dropped back in the order the row drew it', () => {
  const view = mount();
  view.rerender({ live: [step('s2'), step('s3')], saved: [step('s2')] });
  view.rerender({ live: [step('s2'), step('s3'), step('s4')], saved: [step('s2')] });
  expect(view.result.current).toEqual(['s1', 's2', 's3', 's4']);
});
