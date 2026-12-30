/** `/model`, `/resume`, `/permissions` and `/config`, as in the terminal: each opens what the app has for it. */
import type { TriggerItem } from '@/components/trigger-engine/types';
import { openSettings } from '@/features/settings/open-settings';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { configControl, openConfigMenu } from '../config-toolbar/open-config-menu';

const APP_COMMAND = 'app-command';

const command = (id: string, description: string): TriggerItem => ({ id, type: APP_COMMAND, label: id, description });

const ITEMS = [
  command('model', 'Opens the model menu'),
  command('resume', 'Opens Search'),
  command('permissions', 'Opens the permissions menu'),
  command('config', 'Opens Settings'),
];

export const isAppCommand = (item: TriggerItem) => item.type === APP_COMMAND;

/** Those a message box can open whose name starts with what was typed. */
export function appCommands(card: Element | null, typed: string): TriggerItem[] {
  return ITEMS.filter(({ id }) => {
    if (!id.startsWith(typed)) return false;
    return (id !== 'model' && id !== 'permissions') || configControl(card, id) !== undefined;
  });
}

export function runAppCommand(card: Element | null, { id }: TriggerItem): void {
  if (id === 'model' || id === 'permissions') openConfigMenu(card, id);
  else if (id === 'resume') emitSurfaceIntent({ type: 'open-search-palette' });
  else openSettings();
}
