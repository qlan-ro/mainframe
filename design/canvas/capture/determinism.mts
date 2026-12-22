export const CAPTURE_TIME = Date.UTC(2026, 10, 25, 12);

export function installCaptureRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  Math.random = next;
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: () =>
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (digit) =>
        ((Math.floor(next() * 16) & (digit === 'x' ? 15 : 3)) | (digit === 'x' ? 0 : 8)).toString(16),
      ),
  });
}

/** Boards show Mac shortcuts, whichever system captures them. */
export function installCaptureMac() {
  Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: { platform: 'macOS' } });
}
