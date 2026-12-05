import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from './accumulated-item';
import { parseItemMeta } from './parse-item-meta';
import type { ChildrenMap, ParsedItem } from './project-tool-call';

interface ContainerEntry {
  dependencies: readonly ParsedItem[];
  lazyToolImages: boolean;
  message: DisplayMessage;
}

function appendDependencies(group: readonly ParsedItem[], children: ChildrenMap, into: ParsedItem[]): void {
  for (const parsed of group) {
    into.push(parsed);
    if (parsed.item.kind !== 'tool-call' || !parsed.meta.subagent) continue;
    const nested = children.get(parsed.item.id);
    if (nested) appendDependencies(nested, children, into);
  }
}

function withDescendants(group: readonly ParsedItem[], children: ChildrenMap): ParsedItem[] {
  const dependencies: ParsedItem[] = [];
  appendDependencies(group, children, dependencies);
  return dependencies;
}

export class ProjectionCache {
  private readonly parsed = new WeakMap<AccumulatedItem, ParsedItem>();
  private readonly containers = new WeakMap<ParsedItem, ContainerEntry>();
  private readonly stopped = new WeakMap<DisplayMessage, DisplayMessage>();

  parse(item: AccumulatedItem): ParsedItem {
    const cached = this.parsed.get(item);
    if (cached) return cached;
    const parsed = { item, meta: parseItemMeta(item) };
    this.parsed.set(item, parsed);
    return parsed;
  }

  container(
    id: string,
    group: readonly ParsedItem[],
    children: ChildrenMap,
    context: Pick<DisplayMessage, 'chatId' | 'timestamp'> & { lazyToolImages: boolean },
    project: () => DisplayMessage,
  ): DisplayMessage {
    const first = group[0]!;
    const dependencies = children.size > 0 ? withDescendants(group, children) : group;
    const cached = this.containers.get(first);
    if (
      cached &&
      cached.message.id === id &&
      cached.message.chatId === context.chatId &&
      cached.message.timestamp === context.timestamp &&
      cached.lazyToolImages === context.lazyToolImages &&
      cached.dependencies.length === dependencies.length &&
      cached.dependencies.every((item, index) => item === dependencies[index])
    )
      return cached.message;
    const message = project();
    this.containers.set(first, { dependencies, lazyToolImages: context.lazyToolImages, message });
    return message;
  }

  interrupted(message: DisplayMessage): DisplayMessage {
    const cached = this.stopped.get(message);
    if (cached) return cached;
    const stopped = { ...message, metadata: { ...message.metadata, interrupted: true } };
    this.stopped.set(message, stopped);
    return stopped;
  }
}
