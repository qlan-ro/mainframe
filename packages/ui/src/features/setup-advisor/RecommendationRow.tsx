import { useState } from 'react';
import { Check } from 'lucide-react';
import type { AutomationRecommendation as Rec } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { copyCommand } from './copy-command';
import { needsCredentials, guidance } from './setup-steps';

interface Props {
  rec: Rec;
  copied: boolean;
  onCopied: () => void;
  selected?: boolean;
  toggle?: () => void;
}

function Copy({ rec, copied, onCopied }: Props) {
  const [failed, setFailed] = useState(false);
  async function copy() {
    try {
      await copyCommand(rec.command);
      setFailed(false);
      onCopied();
    } catch {
      setFailed(true);
      setTimeout(() => setFailed(false), 1500);
    }
  }
  return (
    <Button data-testid={'automation-recommender-copy-' + rec.id} variant="outline" size="xs" onClick={copy}>
      {failed ? 'Copy failed' : copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

export function RecommendationRow(props: Props) {
  const { rec, selected, toggle } = props;
  const [open, setOpen] = useState(false);
  if (rec.configuredAt)
    return (
      <p className="flex flex-wrap items-center gap-2 px-2 py-2 text-body">
        <Check className="size-4 text-success" />
        {rec.title}
        <span className="break-all text-meta text-muted-foreground">Set up in {rec.configuredAt}</span>
      </p>
    );
  const manual = needsCredentials(rec);
  return (
    <div className="rounded-md px-2 py-1.5 text-body hover:bg-accent">
      <div className="flex items-start gap-2">
        {!manual && toggle && (
          <Checkbox
            className="mt-0.5"
            data-testid={'advisor-check-' + rec.id}
            aria-label={rec.title}
            checked={selected}
            onCheckedChange={toggle}
          />
        )}
        <button
          type="button"
          className="min-w-0 flex-1 text-left break-words focus-visible:focus-line"
          data-testid={'advisor-detail-' + rec.id}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="font-medium">{rec.title}</span>
          {rec.provenance === 'third-party' && <span className="ml-2 text-meta text-warning">Third-party</span>}
          {manual && <span className="ml-2 text-meta text-warning">Needs credentials. Run it yourself.</span>}
          <span className="block text-meta text-muted-foreground">{rec.why}</span>
        </button>
        {manual && !open && <Copy {...props} />}
      </div>
      {open && <Details {...props} />}
    </div>
  );
}

function Details(props: Props) {
  const { rec } = props;
  return (
    <div className="mt-2 space-y-2 text-meta">
      <p className="break-words text-muted-foreground">Found {rec.signal}</p>
      <p>{guidance(rec)}</p>
      <div className="flex items-start gap-2 rounded-md border bg-background p-2">
        <pre className="max-h-44 min-w-0 flex-1 overflow-auto font-mono break-all whitespace-pre-wrap select-text">
          {rec.command}
        </pre>
        <Copy {...props} />
      </div>
    </div>
  );
}
