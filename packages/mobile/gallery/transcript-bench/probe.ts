export const transcriptBenchEnabled = process.env.EXPO_PUBLIC_TRANSCRIPT_BENCH === '1';

export interface TranscriptProbe {
  composer(): void;
  row(id: string): void;
  mount(id: string): () => void;
  layout(): void;
  projection(ms: number): void;
}

export const transcriptProbe: { current?: TranscriptProbe } = {};
