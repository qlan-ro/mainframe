import { FadeLabel } from '@/components/ui/fade-label';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { SmartLink } from '../../smart-actions/SmartLink';
import { Surface } from './Surface';
import { webSources, type WebSource } from './web-sources';

function sourceHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function Sources({ sources }: { sources: readonly WebSource[] }) {
  return (
    <div data-testid="web-search-sources" className="flex flex-wrap gap-1.5">
      {sources.map(({ url, title }) => (
        <Badge key={url} variant="secondary" asChild className="max-w-full">
          <SmartLink href={url} aria-label={title} className="no-underline!">
            <FadeLabel tooltip={title}>{sourceHostname(url)}</FadeLabel>
          </SmartLink>
        </Badge>
      ))}
    </div>
  );
}

export function WebBody({
  url,
  text,
  search = false,
  children,
}: {
  url?: string;
  text?: string;
  /** A web search's result: its pages are listed as sources. */
  search?: boolean;
  children?: ReactNode;
}) {
  const found = search && text ? webSources(text) : { sources: [], text };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {found.sources.length > 0 && <Sources sources={found.sources} />}
      {(url || children || found.text) && (
        <Surface mono={false} className="flex max-h-96 flex-col gap-1 overflow-y-auto px-3 py-2 font-sans text-control">
          {url && (
            <div className="flex w-fit max-w-full text-xs leading-5" data-testid="web-fetch-card-url">
              <FadeLabel tooltip={url}>
                <SmartLink href={url} className="mf-tr-fetch-link font-sans">
                  {url}
                </SmartLink>
              </FadeLabel>
            </div>
          )}
          {children}
          {found.text && (
            <p
              data-testid="web-fetch-card-summary"
              className="font-sans text-control wrap-break-word whitespace-pre-wrap"
            >
              {found.text}
            </p>
          )}
        </Surface>
      )}
    </div>
  );
}
