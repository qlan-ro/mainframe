import { useLeavePage } from './tab-context';
import { useMemo, useState } from 'react';
import { MousePointerClick } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import { Toggle } from '@/components/ui/toggle';
import type { DecodedDraftFile } from './draft-files';

const INTERACTIVE = 'script,svg,canvas,button,select,input,textarea,details';

/** Whether the page has parts its still preview leaves out. */
function isInteractive(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector(INTERACTIVE)) return true;
  return [...doc.querySelectorAll('*')].some((node) => [...node.attributes].some(({ name }) => /^on/i.test(name)));
}

interface Page {
  /** The version on screen. One at a time runs, when the person looking asks for it. */
  version: string;
  file: DecodedDraftFile | null;
  /** False on a worker that can't run pages. */
  runnable: boolean;
  /** Changed text can't run: only a saved version does. */
  unsaved?: boolean;
}

export function useInteractive({ version, file, runnable, unsaved = false }: Page) {
  const leave = useLeavePage();
  const [allowed, setAllowed] = useState('');
  const html = file?.previewKind === 'html' ? file.text : null;
  const offered = useMemo(() => runnable && !!html && isInteractive(html), [runnable, html]);
  const interactive = offered && !unsaved && allowed === version;
  return { offered, unsaved, interactive, toggle: () => leave(() => setAllowed(interactive ? '' : version)) };
}

export function InteractiveToggle({ offered, unsaved, interactive, toggle }: ReturnType<typeof useInteractive>) {
  if (!offered) return null;
  const label = unsaved
    ? 'Save your changes to run this page'
    : interactive
      ? 'Stop running this page'
      : 'Run this page. You choose what it may do, and it starts with everything off';
  return (
    <Hint label={label}>
      <span className="inline-flex">
        <Toggle
          size="sm"
          className="h-6 min-w-6 gap-1 px-1.5 text-xs [&_svg:not([class*='size-'])]:size-3.5"
          aria-label="Interactive"
          data-testid="artifact-interactive"
          disabled={unsaved}
          pressed={interactive}
          onPressedChange={toggle}
        >
          <MousePointerClick aria-hidden />
        </Toggle>
      </span>
    </Hint>
  );
}
