import { FieldMessage } from '@/components/ui/field-feedback';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { DialogScroll } from '@/components/ui/dialog-scroll';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CloudAway } from '../cloud/CloudAway';
import { useUnsavedForm } from '../shared/use-unsaved-form';
import { BotAudience } from './BotAudience';
import { BotScope } from './BotScope';
import { BotSetup } from './BotSetup';
import { useOpenSettingsHere } from './open-settings-here';
import { choiceLabel } from './placement/WorkerSelect';
import { useNewBot, type NewBot } from './use-new-bot';

function Fields({ bot, openWorkers }: { bot: NewBot; openWorkers: () => void }) {
  const { text, audience, everyone, runsOn, scope, busy } = bot;
  return (
    <>
      <Label className="grid gap-2">
        Name
        <Input lead autoFocus data-testid="bot-name" value={text.name} onChange={(e) => text.setName(e.target.value)} />
      </Label>
      {everyone && (
        <Label className="grid gap-2">
          What it is for
          <Input
            data-testid="bot-purpose"
            maxLength={200}
            help={bot.error ? undefined : 'Everyone who can use this bot sees this line. Up to 200 characters.'}
            value={text.purpose}
            onChange={(event) => text.setPurpose(event.target.value)}
          />
        </Label>
      )}
      <Label className="grid gap-2">
        Instructions
        <Textarea
          data-testid="bot-instructions"
          className="max-h-48"
          value={text.instructions}
          onChange={(e) => text.setInstructions(e.target.value)}
        />
      </Label>
      {audience && <BotAudience {...audience} openWorkers={openWorkers} disabled={busy} />}
      {scope && <BotScope {...scope} disabled={busy} worker={choiceLabel(runsOn.choices, runsOn.worker)} />}
      <BotSetup bot={bot} />
    </>
  );
}

interface Props {
  id: string;
  /** What the form starts with. */
  template?: CloudBotTemplate;
  /** Starts with No project. */
  projectless?: boolean;
  close: () => void;
}

export function NewBotDialog({ id, template, projectless, close }: Props) {
  const bot = useNewBot(id, template, projectless, close);
  const { busy, audience } = bot;
  const { leave, keepOpen, shown } = useUnsavedForm({
    changed: bot.text.changed,
    saving: busy,
    notice: 'New bot wasn’t saved',
    onClose: close,
  });
  const openSettings = useOpenSettingsHere();
  const openWorkers = () =>
    leave(() => {
      close();
      void openSettings(id, 'workers');
    });
  return (
    <Dialog open={shown} onOpenChange={(open) => !open && leave()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[90vh] flex-col"
        onInteractOutside={keepOpen}
        {...(audience && { 'aria-describedby': undefined })}
      >
        <DialogHeader>
          <DialogTitle>New bot</DialogTitle>
          {!audience && <DialogDescription>Only you can see this bot and its chats.</DialogDescription>}
        </DialogHeader>
        {bot.everyone && <CloudAway />}
        <form
          className="flex min-h-0 flex-1 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (bot.ready) void bot.submit();
          }}
        >
          <DialogScroll className="pb-1">
            <Fields bot={bot} openWorkers={openWorkers} />
            {!bot.provider.adapters.length && <p role="status">Install a provider to create a bot.</p>}
          </DialogScroll>
          <FieldMessage error={bot.error} />
          <DialogFooter>
            <Button data-testid="bot-cancel" type="button" variant="outline" onClick={() => leave()} disabled={busy}>
              Cancel
            </Button>
            <Button
              data-testid="bot-create"
              type="submit"
              busy={busy}
              disabledReason={bot.ready ? undefined : 'Fill in the name and provider first'}
            >
              {bot.error ? 'Try again' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
