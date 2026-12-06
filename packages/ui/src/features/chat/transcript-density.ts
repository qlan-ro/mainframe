export function isTouchTranscript() {
  return typeof document !== 'undefined' && document.documentElement.dataset.transcriptDensity === 'touch';
}
