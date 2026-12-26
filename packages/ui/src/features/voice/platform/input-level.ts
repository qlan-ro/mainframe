import { create } from 'zustand';

interface Reading {
  level: number;
  silent: boolean;
  name: string;
}
export const useInputLevel = create<{ reading?: Reading }>(() => ({}));
const stops = new WeakMap<MediaStream, () => void>();

export function stopMeasuring(stream: MediaStream) {
  stops.get(stream)?.();
  stops.delete(stream);
}

export function measureInput(stream: MediaStream) {
  if (typeof AudioContext === 'undefined') return;
  let context: AudioContext | undefined;
  try {
    const audio = (context = new AudioContext());
    const meter = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(meter);
    const data = new Float32Array(meter.fftSize);
    let lastSound = performance.now();
    const timer = setInterval(() => {
      const track = stream.getAudioTracks()[0];
      if (!track?.enabled || track.readyState === 'ended' || audio.state !== 'running') {
        lastSound = performance.now();
        useInputLevel.setState({ reading: undefined });
        return;
      }
      meter.getFloatTimeDomainData(data);
      const level = Math.sqrt(data.reduce((sum, n) => sum + n * n, 0) / data.length);
      if (level > 0.005) lastSound = performance.now();
      useInputLevel.setState({
        reading: { level, silent: performance.now() - lastSound >= 5000, name: track.label || 'the microphone' },
      });
    }, 100);
    stops.set(stream, () => {
      clearInterval(timer);
      useInputLevel.setState({ reading: undefined });
      void audio.close().catch(() => {});
    });
    stream.getAudioTracks()[0]?.addEventListener('ended', () => stopMeasuring(stream), { once: true });
  } catch {
    void context?.close().catch(() => {});
  }
}
