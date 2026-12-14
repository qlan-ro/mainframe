import './transcript-edge-fades.css';

/**
 * The plain list's top and bottom edge fades, as two gradient strips over the scroller instead of the
 * `scroll-fade-y` mask. A mask on a scroller that holds every row made WebKit re-composite the whole
 * content on each change: a streaming reply ran at 4 frames a second with 200 rows (130 frames in 10 s
 * against 486 without the mask). The strips are as tall as the content's vertical padding
 * (`--mf-edge-fade-size`: 1rem, a line on touch), so at rest they cover no text, and rows pass under them
 * as the reader scrolls. Their ramp is eased (`transcript-edge-fades.css`).
 */
export function TranscriptEdgeFades() {
  return (
    <>
      <div
        aria-hidden
        data-testid="chat-thread-fade-top"
        data-transcript-edge-fade="top"
        className="pointer-events-none absolute inset-x-0 top-0 z-10"
      />
      <div
        aria-hidden
        data-testid="chat-thread-fade-bottom"
        data-transcript-edge-fade="bottom"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10"
      />
    </>
  );
}
