import { useMemo, useState } from 'react';
import { MousePointerClick } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import { Toggle } from '@/components/ui/toggle';
import type { DecodedDraftFile } from './draft-files';
import { isInteractive } from './interactive-report';

/** Interaction is allowed for one version at a time, by the person looking, and starts off. */
export function useInteractive(version: string, file: DecodedDraftFile | null) {
  const [allowed, setAllowed] = useState('');
  const html = file?.previewKind === 'html' ? file.text : null;
  const offered = useMemo(() => !!html && isInteractive(html), [html]);
  const interactive = offered && allowed === version;
  return { offered, interactive, toggle: () => setAllowed(interactive ? '' : version) };
}

export function InteractiveToggle({ offered, interactive, toggle }: ReturnType<typeof useInteractive>) {
  if (!offered) return null;
  return (
    <Hint
      label={interactive ? 'Stop running this page' : 'Run this page. It gets no network, saved data or app access'}
    >
      <span className="inline-flex">
        <Toggle
          size="sm"
          className="h-6 min-w-6 gap-1 px-1.5 text-xs [&_svg:not([class*='size-'])]:size-3.5"
          aria-label="Interactive"
          data-testid="artifact-interactive"
          pressed={interactive}
          onPressedChange={toggle}
        >
          <MousePointerClick aria-hidden />
        </Toggle>
      </span>
    </Hint>
  );
}
