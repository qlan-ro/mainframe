import { useState } from 'react';
import { Check } from 'lucide-react';
import type { AutomationRecommendation as Rec, SetupAdvisorReport } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { RecommendationRow } from './RecommendationRow';
import { setupMessage } from './setup-steps';
const sections = [
  ['mcp', 'MCP servers', 'Connect Claude to tools and services.'],
  ['hooks', 'Hooks', 'Run a command before or after Claude uses a tool.'],
  ['subagents', 'Subagents', 'Give a specialist its own instructions.'],
  ['plugins', 'Plugins', 'Add tools and commands to Claude Code.'],
] as const;
const THIN_NOTE = 'We detected only a few signals here, so the list is short.';

interface SetupAdvisorSheetProps {
  report: SetupAdvisorReport | null;
  loading: boolean;
  error: string | null;
  copiedIds: ReadonlySet<string>;
  onSetup: (message: string) => void;
  onCopy: (recId: string) => void;
  onRetry: () => void;
}

function LoadingBody() {
  return (
    <div data-testid="automation-recommender-loading" className="p-4">
      <p className="mb-3 text-sm text-muted-foreground">Fingerprinting your project…</p>
      <div className="mb-3 h-8 animate-pulse rounded-md bg-muted" />
      <div className="h-16 animate-pulse rounded-md bg-muted" />
    </div>
  );
}

function ErrorBody({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="p-4">
      <p className="text-sm font-medium text-foreground">Couldn&apos;t analyze this project.</p>
      <p className="mt-1 text-xs text-muted-foreground">{error}</p>
      <Button size="sm" className="mt-3" data-testid="automation-recommender-retry" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function SetupAdvisorSheet(props: SetupAdvisorSheetProps) {
  const { loading, error, report, onRetry } = props;
  if (!report) {
    if (loading) return <LoadingBody />;
    return error ? <ErrorBody error={error} onRetry={onRetry} /> : null;
  }
  const rows = report.recommendations.filter((r) => r.category !== 'skills');
  const signals = report.fingerprint.signals;
  const done = rows.filter((r) => r.configuredAt).length;
  return (
    <>
      <div className="max-h-24 shrink-0 overflow-auto border-b px-4 py-3 text-meta text-muted-foreground">
        {rows.length > 0 && (
          <p>
            {done} of {rows.length} set up
          </p>
        )}
        {signals.length < 3 ? THIN_NOTE : <p className="break-words">Based on {signals.join(', ')}</p>}
      </div>
      {rows.length ? (
        <Suggestions {...props} rows={rows} />
      ) : (
        <p className="p-4 text-body">
          {report.recommendations.length
            ? 'See Skills for this project’s suggestions.'
            : 'No recommendations for this project yet.'}
        </p>
      )}
    </>
  );
}

function Suggestions({ rows, onSetup, onCopy, copiedIds }: SetupAdvisorSheetProps & { rows: Rec[] }) {
  const [checked, setChecked] = useState<string[]>([]);
  const selected = rows.filter((r) => checked.includes(r.id));
  function toggle(id: string) {
    setChecked((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }
  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3">
        {sections.map(([key, title, help]) => {
          const group = rows.filter((r) => r.category === key);
          if (!group.length) return null;
          const left = group.filter((r) => !r.configuredAt).length;
          return (
            <section key={key}>
              <SectionHeader trailing={left || <Check aria-label="All set up" className="size-3.5 text-success" />}>
                {title}
              </SectionHeader>
              {left > 0 && <p className="px-2 pb-1 text-meta text-muted-foreground">{help}</p>}
              {group.map((rec) => (
                <RecommendationRow
                  key={rec.id}
                  rec={rec}
                  copied={copiedIds.has(rec.id)}
                  onCopied={() => onCopy(rec.id)}
                  selected={checked.includes(rec.id)}
                  toggle={() => toggle(rec.id)}
                />
              ))}
            </section>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
        <span className="text-meta text-muted-foreground">
          {selected.length} selected. Review the draft before sending.
        </span>
        <Button
          data-testid="advisor-setup"
          disabledReason={selected.length ? undefined : 'Choose a suggestion first'}
          onClick={() => onSetup(setupMessage(selected))}
        >
          Set up in a new session
        </Button>
      </div>
    </>
  );
}
