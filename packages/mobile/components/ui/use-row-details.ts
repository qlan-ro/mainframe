import { useState } from 'react';

export function useRowDetails(label: string) {
  const [expanded, setExpanded] = useState(false);
  const details = {
    accessibilityLabel: label,
    accessibilityHint: expanded ? 'Hold to collapse details' : 'Hold to show full details',
    accessibilityState: { expanded },
    onLongPress: () => setExpanded((value) => !value),
  };
  return { details, lines: expanded ? undefined : 1 };
}
