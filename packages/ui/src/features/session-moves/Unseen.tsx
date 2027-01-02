import { TriangleAlert } from 'lucide-react';
import type { UnseenContent } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

const LOSSES: Record<UnseenContent['losses'][number], string> = {
  attachment: 'A message attachment stays here.',
  botAnswer: 'A bot’s answer stays here.',
  scheduled: 'The agent scheduled work, which stops when the session moves.',
  ignored: 'There are files Git ignores now. They stay here.',
};

function names({ items, total }: UnseenContent['secrets']) {
  const more = total - items.length;
  return items.join(', ') + (more > 0 ? ` and ${more} more` : '');
}

/** What came up after the offer, which goes nowhere until its sender confirms it. */
export function Unseen({ unseen }: { unseen: UnseenContent }) {
  const { secrets, excluded, losses } = unseen;
  if (!secrets.total && !excluded.total && !losses.length) return null;
  return (
    <Alert className="border-warning-border bg-warning-surface" data-testid="hand-off-unseen">
      <TriangleAlert className="text-warning" />
      <AlertTitle>New since your offer</AlertTitle>
      <AlertDescription className="text-foreground">
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {excluded.total > 0 && (
            <li>{names(excluded)} stayed here before, because Git ignored it. Now it would go along.</li>
          )}
          {secrets.total > 0 && <li>{names(secrets)} can hold passwords or keys, and would go along.</li>}
          {losses.map((kind) => (
            <li key={kind}>{LOSSES[kind]}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
