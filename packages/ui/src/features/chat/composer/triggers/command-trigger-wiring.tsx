import type { TriggerItem } from '@/components/trigger-engine/types';
import { isAppCommand } from './app-commands';

export function commandItemTestId(item: TriggerItem): string | undefined {
  if (isAppCommand(item)) return `composer-app-command-item-${item.id}`;
  return item.type === 'command' ? `composer-command-item-${item.id}` : undefined;
}

export function closestNames(items: TriggerItem[], query: string) {
  const rank = (item: TriggerItem) => {
    const names = [item.label.toLowerCase()];
    if (item.type === 'skill') names.push(item.id.toLowerCase());
    if (names.includes(query)) return 0;
    if (names.some((name) => name.startsWith(query))) return 1;
    return names.some((name) => name.includes(query)) ? 2 : 3;
  };
  return items.sort((a, b) => rank(a) - rank(b));
}
