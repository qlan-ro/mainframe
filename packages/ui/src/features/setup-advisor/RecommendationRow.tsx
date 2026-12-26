import { useState } from 'react';
import { Check, KeyRound } from 'lucide-react';
import type { AutomationRecommendation as Rec } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { copyCommand } from './copy-command';
import { ThirdPartyBadge } from './ThirdPartyBadge';
import { credentialNote, needsCredentials, guidance } from './setup-steps';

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
  const done = copied && !failed;
  return (
    <Button
      data-testid={'automation-recommender-copy-' + rec.id}
      variant="outline"
      size="xs"
      className={cn(done && 'text-success hover:text-success')}
      onClick={copy}
    >
      {done && <Check />}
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
          {rec.provenance === 'third-party' && <ThirdPartyBadge />}
          {manual && !open && (
            <span className="ml-2 text-meta text-warning">
              <KeyRound className="mr-1 inline size-3.5" />
              {credentialNote(rec)}
            </span>
          )}
          <span className="block text-meta text-muted-foreground">{rec.why}</span>
        </button>
        {manual && !open && <Copy {...props} />}
      </div>
      {open && <Details {...props} />}
      {props.copied && (
        <p className="mt-1 text-meta text-muted-foreground">Once you have run it, this row turns into “Set up”.</p>
      )}
    </div>
  );
}

function Details(props: Props) {
  const { rec } = props;
  const manual = needsCredentials(rec);
  return (
    <div className="mt-2 space-y-2 text-meta">
      <p className="break-words text-muted-foreground">Found {rec.signal}</p>
      <p className={cn(manual && 'text-warning')}>
        {manual && <KeyRound className="mr-1 inline size-3.5" />}
        {guidance(rec)}
      </p>
      <div className="flex items-start gap-2 rounded-md border bg-background p-2">
        <pre className="max-h-44 min-w-0 flex-1 overflow-auto font-mono break-all whitespace-pre-wrap select-text">
          {rec.command}
        </pre>
        <Copy {...props} />
      </div>
    </div>
  );
}
