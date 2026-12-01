/**
 * The description mfToast hands to sonner: clamped to three lines, and it
 * reports overflow once so the toast can grow a Details button.
 */
import * as React from 'react';

export function ClampedDescription({ text, onOverflow }: { text: string; onOverflow?: () => void }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const reported = React.useRef(false);
  // No deps on purpose: re-measure each render until overflow is reported.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!onOverflow || reported.current || !el) return;
    if (el.scrollHeight > el.clientHeight) {
      reported.current = true;
      onOverflow();
    }
  });
  return (
    <span ref={ref} data-testid="toast-description" className="line-clamp-3 break-words whitespace-pre-wrap">
      {text}
    </span>
  );
}
