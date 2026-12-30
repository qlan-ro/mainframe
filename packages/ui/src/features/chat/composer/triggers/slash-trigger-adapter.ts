import { closestNames } from './command-trigger-wiring';
import type { CustomCommand, Skill } from '@qlan-ro/mainframe-types';
import type { TriggerAdapter, TriggerItem } from '@/components/trigger-engine/types';
import { buildSkillsTriggerAdapter } from './skills-trigger-adapter';

const toItem = (c: CustomCommand): TriggerItem => ({
  id: c.name,
  type: 'command',
  label: c.name,
  description: c.description,
  ...(c.argumentHint && { argumentHint: c.argumentHint }),
});

export function buildSlashTriggerAdapter(
  skills: Skill[],
  commands: CustomCommand[],
  group: (items: TriggerItem[]) => TriggerItem[],
  /** The app's own commands that start with what was typed. */
  ownCommands: (typed: string) => TriggerItem[] = () => [],
): TriggerAdapter {
  const skillsAdapter = buildSkillsTriggerAdapter(skills);
  const commandItems = commands.map(toItem);
  return {
    // Search-first, like the skills adapter: no categories, so `computeNavigation`
    // calls `search()` even for `query === ''` and a bare `/` lists everything.
    categories: () => [],
    categoryItems: (categoryId) => [...commandItems, ...skillsAdapter.categoryItems(categoryId)],
    search: (q) => {
      if (!q) return group([...commandItems, ...skillsAdapter.categoryItems('')]);
      const needle = q.toLowerCase();
      const matched = commands.filter((c) => `${c.name} ${c.description}`.toLowerCase().includes(needle));
      const own = ownCommands(needle);
      const named = own.filter((item) => item.id === needle);
      const begun = own.filter((item) => item.id !== needle);
      return closestNames([...named, ...matched.map(toItem), ...(skillsAdapter.search?.(q) ?? []), ...begun], needle);
    },
  };
}
