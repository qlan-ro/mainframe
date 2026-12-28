import { Trash2Icon } from 'lucide-react';
import { listNames } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { AutomationStep, Credential } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { providerDisplayName } from '@/features/automations/steps/provider-copy';
import { formatShortDate } from '@/features/cloud-team/cloud-errors';
import { Name } from '@/features/credentials/Name';
import { RowMenu } from '../shared/SettingRow';
import type { Credentials } from './use-credentials';

function uses(steps: AutomationStep[], label: string): boolean {
  return steps.some((step) => {
    switch (step.kind) {
      case 'run_action':
        return step.credential === label;
      case 'parallel':
        return step.branches.some((branch) => uses(branch, label));
      case 'if':
        return uses(step.then, label) || uses(step.otherwise, label);
      case 'retry':
      case 'repeat':
      case 'loop':
        return uses(step.steps, label);
      default:
        return false;
    }
  });
}

function consumers(data: Credentials, label: string) {
  return data.automations?.filter((a) => uses(a.definition.steps, label)).map((a) => `“${a.name}”`);
}

function usage(data: Credentials, label: string) {
  const names = consumers(data, label);
  if (names === undefined) return 'Couldn’t check which automations use it';
  if (label === 'github') names.push('your linked GitHub issues');
  return names.length ? 'Used by ' + listNames(names) : 'No automation uses it';
}

export function removalWarning(data: Credentials, label: string) {
  const names = consumers(data, label);
  if (names === undefined) return 'Its value is deleted. We couldn’t check which automations will stop.';
  const provider = providerDisplayName(label);
  const stops = names.length
    ? [`${listNames(names)} ${names.length === 1 ? 'fails at its' : 'fail at their'} ${provider} step`]
    : [];
  if (label === 'github') stops.push(`${names.length ? 'your' : 'Your'} linked issues stop syncing`);
  if (!stops.length) return 'Its value is deleted. No automation uses it.';
  return `Its value is deleted. ${stops.join(' and ')} until you connect ${provider} again.`;
}

export function AutomationCredentials({
  data,
  onRemove,
}: {
  data: Credentials;
  onRemove: (key: Credential, event: Event) => void;
}) {
  if (!data.keys.length) return null;
  return (
    <section className="grid gap-1">
      <h2 className="text-label font-medium text-muted-foreground">For automations</h2>
      <p className="text-meta text-muted-foreground">You connect these in an automation’s steps.</p>
      <ul className="divide-y divide-border">
        {data.keys.map((key) => {
          const name = providerDisplayName(key.name);
          return (
            <li key={key.id} className="group/row flex items-start justify-between gap-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium">
                  <Name text={name} />
                </p>
                <p className="mt-0.5 text-meta wrap-anywhere text-muted-foreground">
                  {usage(data, key.name)} ·{' '}
                  {key.lastUsedAt ? 'Last used ' + formatShortDate(key.lastUsedAt) : 'Not used yet'}
                </p>
              </div>
              <RowMenu label={'More for ' + name} testId={'automation-key-' + key.id + '-menu'}>
                <DropdownMenuItem
                  variant="destructive"
                  data-testid={'automation-key-' + key.id + '-remove'}
                  onSelect={(event) => onRemove(key, event)}
                >
                  <Trash2Icon />
                  Remove…
                </DropdownMenuItem>
              </RowMenu>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
