import type { TriggerItem } from '@/components/trigger-engine/types';

const key = (item: TriggerItem) => JSON.stringify([item.type, item.id]);

export function recentSlash(scope: string) {
  const storageKey = 'mf:recent-slash:' + scope;
  const read = (): string[] => {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(0, 5) : [];
    } catch {
      return [];
    }
  };
  return {
    remember(item: TriggerItem) {
      const id = key(item);
      const next = [id, ...read().filter((old) => old !== id)].slice(0, 5);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Storage may be disabled. The pick still belongs in the message.
      }
    },
    group(items: TriggerItem[]) {
      const recent = read();
      const rank = (item: TriggerItem) => recent.indexOf(key(item));
      const first = items.filter((item) => rank(item) >= 0);
      if (!first.length) return items;
      return [
        ...first.sort((a, b) => rank(a) - rank(b)).map((item) => ({ ...item, section: 'Used lately' })),
        ...items.filter((item) => rank(item) < 0).map((item) => ({ ...item, section: 'All' })),
      ];
    },
  };
}
