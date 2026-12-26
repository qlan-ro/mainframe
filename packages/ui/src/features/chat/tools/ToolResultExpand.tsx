'use client';

/**
 * ToolResultExpand — on-demand "show full output" for truncated tool results.
 *
 * The daemon truncates large tool outputs and exposes the full content via
 * GET /api/chats/:chatId/tool-result/:toolUseId. This component renders the
 * truncated preview and fetches the full text when the user requests it.
 *
 * Port contract: the DaemonPortProvider port when one is mounted (the phone
 * embed has no host port), else host.daemon.port().
 *
 * Props accept chatId/toolUseId explicitly so the component can be used
 * anywhere in the tool-card tree without requiring a full ChatRuntime.
 */
import { Button } from '@/components/ui/button';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { OutputLocations } from './bodies/OutputLocations';
import { useState, useEffect, type ReactNode } from 'react';
import { useHost } from '@/lib/host';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getToolResultContent } from '@/lib/api/chats';
import { useRetainedValue } from '@/components/ui/disclosure-state';

// ---------------------------------------------------------------------------
// Byte formatter (shared with the collapse state)
// ---------------------------------------------------------------------------

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

// ---------------------------------------------------------------------------
// ToolResultExpand
// ---------------------------------------------------------------------------

export interface ToolResultExpandProps {
  chatId: string;
  toolUseId: string;
  /** The saved sub-agent whose transcript holds the call, when it is not the chat's own. */
  agentId?: string;
  truncatedContent: string;
  fullBytes: number;
  renderPreview?: (content: string) => ReactNode;
  /** Printed ahead of the full output once it loads. */
  lead?: ReactNode;
}

type FetchState = 'idle' | 'loading' | 'error' | 'gone';

export function ToolResultExpand({
  chatId,
  toolUseId,
  agentId,
  truncatedContent,
  fullBytes,
  renderPreview,
  lead,
}: ToolResultExpandProps) {
  const host = useHost();
  const [full, setFull] = useRetainedValue<string | null>(`full-output:${chatId}:${toolUseId}`, null);
  const [fetchState, setFetchState] = useState<FetchState>('idle');
  const known = useKnownDaemonPort();
  const [hostPort, setPort] = useState<number | null>(null);
  const port = known ?? hostPort;

  useEffect(() => {
    if (known !== null) return;
    host.daemon
      .port()
      .then(setPort)
      .catch((err: unknown) => {
        console.warn('[tool-result-expand] getDaemonPort failed', err);
      });
  }, [host, known]);

  const expand = async () => {
    if (port == null) return;
    setFetchState('loading');
    try {
      const content = await getToolResultContent(port, chatId, toolUseId, agentId);
      setFull(content);
      setFetchState('idle');
    } catch (err: unknown) {
      console.warn('[tool-result-expand] fetch failed', err);
      setFetchState(err instanceof ApiRequestError && err.status === 404 ? 'gone' : 'error');
    }
  };

  return full === null ? (
    <ToolResultPreview
      content={truncatedContent}
      renderPreview={renderPreview}
      state={fetchState}
      disabled={port === null}
      fullBytes={fullBytes}
      onExpand={expand}
    />
  ) : (
    <ExpandedToolResult content={full} lead={lead} onCollapse={() => setFull(null)} />
  );
}

function ExpandedToolResult({
  content,
  lead,
  onCollapse,
}: {
  content: string;
  lead?: ReactNode;
  onCollapse: () => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <pre
        data-testid="tool-result-expand-full"
        className="text-xs wrap-break-word whitespace-pre-wrap text-foreground"
      >
        {lead}
        <OutputLocations text={content} />
      </pre>
      <Button
        data-testid="tool-result-expand-collapse"
        variant="ghost"
        size="xs"
        className="self-start text-muted-foreground"
        onClick={onCollapse}
      >
        Collapse
      </Button>
    </div>
  );
}

function ToolResultPreview({
  content,
  state,
  disabled,
  fullBytes,
  onExpand,
  renderPreview,
}: {
  content: string;
  state: FetchState;
  disabled: boolean;
  fullBytes: number;
  onExpand: () => void;
  renderPreview?: ToolResultExpandProps['renderPreview'];
}) {
  return (
    <div className="flex flex-col gap-1">
      {renderPreview ? (
        renderPreview(content)
      ) : (
        <pre className="mf-tr-mono whitespace-pre text-foreground">
          <OutputLocations text={content} />
        </pre>
      )}
      {state === 'gone' ? (
        <span className="text-xs text-muted-foreground">The full output is no longer kept</span>
      ) : (
        <div className="flex min-w-0 items-center gap-2">
          <Button
            data-testid="tool-result-expand-toggle"
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            busy={state === 'loading'}
            disabledReason={disabled ? 'This worker is offline' : undefined}
            error={state === 'error' ? 'Couldn’t load the full output' : undefined}
            onClick={onExpand}
          >
            Show full output · {fmtBytes(fullBytes)}
          </Button>
        </div>
      )}
    </div>
  );
}
