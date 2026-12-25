import type { TriggerItem } from '@/components/trigger-engine/types';

export function commandItemTestId(item: TriggerItem): string | undefined {
  return item.type === 'command' ? `composer-command-item-${item.id}` : undefined;
}

export function closestNames(items: TriggerItem[], query: string) {
  const rank = (item: TriggerItem) => {
    const label = item.label.toLowerCase();
    return label.startsWith(query) ? 0 : label.includes(query) ? 1 : 2;
  };
  return items.sort((a, b) => rank(a) - rank(b));
}
