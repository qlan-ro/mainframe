import type { TriggerItem } from '@/components/trigger-engine/types';

export function commandItemTestId(item: TriggerItem): string | undefined {
  return item.type === 'command' ? `composer-command-item-${item.id}` : undefined;
}

export function closestNames(items: TriggerItem[], query: string) {
  const rank = (item: TriggerItem) => {
    const names = [item.label.toLowerCase()];
    if (item.type === 'skill') names.push(item.id.toLowerCase());
    if (names.some((name) => name.startsWith(query))) return 0;
    return names.some((name) => name.includes(query)) ? 1 : 2;
  };
  return items.sort((a, b) => rank(a) - rank(b));
}
