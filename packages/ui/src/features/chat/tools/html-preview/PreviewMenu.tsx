import { Ellipsis } from 'lucide-react';
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SaveToDownloads } from '@/features/page-file/SaveToDownloads';
import { readHtmlPreview } from '@/lib/api/html-previews';

interface Props {
  chatId: string;
  toolCallId: string;
  reference: HtmlPreviewRef;
  testId: string;
}

/** Lies on the page's top right corner while the pointer is on the page. */
export function PreviewMenu({ chatId, toolCallId, reference, testId }: Props) {
  const title = reference.title ?? 'HTML preview';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="icon-xs"
          data-testid={`${testId}-menu`}
          aria-label={`Actions for ${title}`}
          className="absolute top-2 right-2 opacity-0 group-hover/page:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <SaveToDownloads
          testId={`${testId}-save`}
          page={{ title, ending: '.html', content: () => readHtmlPreview(chatId, reference.previewId, toolCallId) }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
