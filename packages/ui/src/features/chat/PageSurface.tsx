import { useContext, type ReactNode } from 'react';
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { NativePageHost, useNativePage, type NativePage } from './native-pages';

interface Props {
  page: NativePage;
  testId: string;
  /** Read out with the title, such as the file's path. */
  description?: string;
  children: ReactNode;
}

/** Mounted with the open dialog's content, so a closed page is never announced. */
function Announce({ page }: { page: NativePage }) {
  useNativePage(page);
  return null;
}

/** A page over the whole phone transcript. It goes inside an open Dialog. */
export function PageSurface({ page, testId, description, children }: Props) {
  const hosted = useContext(NativePageHost);
  return (
    <DialogContent
      data-testid={testId}
      data-native-page={page.kind}
      showCloseButton={!hosted}
      closeButtonClassName="top-0.5 right-0.5 size-11"
      overlayClassName="hidden"
      className="top-0 left-0 flex h-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 shadow-none ring-0 data-closed:animate-none data-open:animate-none sm:max-w-none"
      {...(!description && { 'aria-describedby': undefined })}
    >
      <Announce page={page} />
      <DialogTitle className={cn(hosted ? 'sr-only' : 'flex h-12 shrink-0 items-center border-b pr-14 pl-4')}>
        {hosted ? page.title : <FadeLabel>{page.title}</FadeLabel>}
      </DialogTitle>
      {description && <DialogDescription className="sr-only">{description}</DialogDescription>}
      <div className="relative min-h-0 flex-1">{children}</div>
    </DialogContent>
  );
}
