/**
 * Fetched pages and web results, in the UI face. A search's pages are shadcn Trace's Sources pattern: a `Trace` of link
 * rows under the search's own row, each opening where Settings › "Open links in" says (T1d), then what it said.
 */
import type { ReactNode } from 'react';
import { ArrowUpRight, Globe } from 'lucide-react';
import { Trace, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { SmartLink } from '../../smart-actions/SmartLink';
import { Surface } from './Surface';
import { webSources, type WebSource } from './web-sources';

function Sources({ sources }: { sources: readonly WebSource[] }) {
  return (
    <Trace data-testid="web-search-sources" className="gap-1.5">
      {sources.map((source) => (
        <SmartLink key={source.url} href={source.url} title={source.url} className="no-underline!">
          <TraceLine>
            <TraceIcon>
              <Globe />
            </TraceIcon>
            <TraceTitle>{source.title}</TraceTitle>
            <TraceIcon>
              <ArrowUpRight />
            </TraceIcon>
          </TraceLine>
        </SmartLink>
      ))}
    </Trace>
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
            <div className="w-fit max-w-full truncate text-xs leading-5" data-testid="web-fetch-card-url">
              <SmartLink href={url} className="mf-tr-fetch-link font-sans">
                {url}
              </SmartLink>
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
