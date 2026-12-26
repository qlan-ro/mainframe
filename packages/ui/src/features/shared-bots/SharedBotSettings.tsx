import type { ReactNode } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { audienceText, personName, type Audience } from './audience';

interface Props {
  bot: SharedBot;
  runsWith: string;
  audience: Audience;
  /** The reader's membership. */
  mine: string;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** What a member sees of a shared bot. */
export function SharedBotSettings({ bot, runsWith, audience, mine }: Props) {
  return (
    <div data-testid={'shared-bot-settings-' + bot.id}>
      <p className="py-2 text-body text-muted-foreground">Only the project owner can change this bot.</p>
      <dl className="divide-y divide-border border-y border-border text-body">
        {bot.purpose && <Fact label="What it is for">{bot.purpose}</Fact>}
        <Fact label="Provider">{runsWith}</Fact>
        <Fact label="Runs on">{bot.workerName}</Fact>
        <Fact label="Created by">{personName(audience, bot.createdBy, mine)}</Fact>
        <Fact label="Who can use it">
          {audienceText(audience, bot)}. They can all read every conversation with it, and so can people added later.
        </Fact>
      </dl>
    </div>
  );
}
