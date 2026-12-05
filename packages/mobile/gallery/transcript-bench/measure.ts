import { chatId, createReplay, liveCount } from './replay';
import { transcriptProbe } from './probe';
import { useChatsStore } from '../../store/chats';

function collectStreaming() {
  let frame = 0;
  let previous = 0;
  let projectionTotal = 0;
  const gaps: number[] = [];
  const counts = { composer: 0, settledRow: 0, refreshes: 0, maxProjectionMs: 0, maxJsFrameGapMs: 0 };
  function sample(now: number) {
    counts.maxJsFrameGapMs = Math.max(counts.maxJsFrameGapMs, now - previous);
    gaps.push(now - previous);
    previous = now;
    frame = requestAnimationFrame(sample);
  }

  return {
    counts,
    start() {
      previous = performance.now();
      frame = requestAnimationFrame(sample);
    },
    stop: () => cancelAnimationFrame(frame),
    projection(ms: number) {
      counts.refreshes++;
      projectionTotal += ms;
      counts.maxProjectionMs = Math.max(counts.maxProjectionMs, ms);
    },
    result: () => ({
      ...counts,
      meanProjectionMs: projectionTotal / counts.refreshes,
      meanJsFrameGapMs: gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
    }),
  };
}

export function measure(
  rate: number,
  started: number,
  done: (result: Record<string, number>) => void,
  failed: (error: unknown) => void,
) {
  const live = collectStreaming();
  let firstRow = 0;
  const mountedRows = new Set<string>();
  let peakMountedRows = 0;
  let settledUnmounted = false;
  let settledId: string | undefined;
  let drain: ReturnType<typeof setTimeout>;
  const timeout = setTimeout(() => failed(new Error('Transcript benchmark timed out')), 60000);
  const replay = createReplay();

  function cleanup() {
    transcriptProbe.current = undefined;
    live.stop();
    clearTimeout(drain);
    clearTimeout(timeout);
    replay.close();
  }

  function startStream() {
    const messages = useChatsStore.getState().messages.get(chatId) ?? [];
    const settled = [...messages].reverse().find(({ id }) => mountedRows.has(id));
    if (!settled) return failed(new Error('No settled row mounted before streaming'));
    settledId = settled.id;
    live.start();
    replay.stream(rate, (elapsedMs) => {
      drain = setTimeout(() => {
        cleanup();
        if (!live.counts.refreshes) return failed(new Error('No live transcript refreshes'));
        if (!mountedRows.has(settled.id) || settledUnmounted) {
          return failed(new Error('The settled row was not mounted for the full stream'));
        }
        done({
          rate,
          updates: liveCount,
          elapsedMs,
          achievedRate: (liveCount * 1000) / elapsedMs,
          firstRowMs: firstRow,
          peakMountedRows,
          loadedRows: messages.length,
          ...live.result(),
        });
      }, 250);
    });
  }

  transcriptProbe.current = {
    composer: () => {
      if (settledId) live.counts.composer++;
    },
    row: (id) => {
      if (id === settledId) live.counts.settledRow++;
    },
    projection: (ms) => {
      if (settledId) live.projection(ms);
    },
    mount: (id) => {
      mountedRows.add(id);
      peakMountedRows = Math.max(peakMountedRows, mountedRows.size);
      return () => {
        mountedRows.delete(id);
        if (id === settledId) settledUnmounted = true;
      };
    },
    layout: () => {
      if (firstRow) return;
      firstRow = performance.now() - started;
      drain = setTimeout(startStream, 0);
    },
  };
  return cleanup;
}
