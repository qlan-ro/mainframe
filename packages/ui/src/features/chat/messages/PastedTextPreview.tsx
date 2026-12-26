import { StateRow } from '@/features/shared/StateRow';
import { lazy, Suspense, useRef, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

const PastedTextEditor = lazy(() => import('./PastedTextEditor'));

const LOADING = 'Loading the pasted text…';

function PastedText({ text, failed, onRetry }: { text?: string; failed: boolean; onRetry: () => void }) {
  if (failed)
    return (
      <StateRow
        state="failed"
        message="Couldn’t load the pasted text"
        reason="The worker didn’t send it"
        onRetry={onRetry}
        testId="pasted-text-retry"
      />
    );
  if (text === undefined)
    return <StateRow state="loading" message={LOADING} onRetry={onRetry} testId="pasted-text-retry" />;
  return (
    <Suspense fallback={<StateRow state="loading" message={LOADING} onRetry={null} />}>
      <PastedTextEditor text={text} />
    </Suspense>
  );
}

export function PastedTextPreview({
  name,
  load,
  onInsert,
  children,
}: {
  name: string;
  load: () => Promise<string>;
  onInsert?: (text: string) => void;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  const request = useRef(0);

  function changeOpen(next: boolean) {
    const current = ++request.current;
    setOpen(next);
    setText(undefined);
    setFailed(false);
    if (!next) return;
    void load().then(
      (value) => {
        if (request.current === current) setText(value);
      },
      () => {
        if (request.current === current) setFailed(true);
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="min-w-0 sm:max-w-3xl" data-testid="pasted-text-preview">
        <DialogTitle fade className="pr-8">
          {name}
        </DialogTitle>
        <PastedText text={text} failed={failed} onRetry={() => changeOpen(true)} />
        {onInsert && text !== undefined && (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            data-testid="pasted-text-insert"
            onClick={() => {
              changeOpen(false);
              onInsert(text);
            }}
          >
            Insert as text
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
