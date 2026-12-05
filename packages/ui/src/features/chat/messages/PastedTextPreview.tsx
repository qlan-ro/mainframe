import { lazy, Suspense, useRef, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

const PastedTextEditor = lazy(() => import('./PastedTextEditor'));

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
        <DialogTitle className="break-all">{name}</DialogTitle>
        {text === undefined ? (
          <p role="status">{failed ? 'Could not load pasted text.' : 'Loading pasted text…'}</p>
        ) : (
          <Suspense fallback={<p role="status">Loading pasted text…</p>}>
            <PastedTextEditor text={text} />
          </Suspense>
        )}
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
