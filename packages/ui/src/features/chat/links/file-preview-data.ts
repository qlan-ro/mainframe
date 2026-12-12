import { fileOpenPaths, type FileBases } from '@/lib/files/file-ref';
import { resolveToolDiff } from '@qlan-ro/mainframe-client-core/transcript/tools/shared/diff-data';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import type { TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { asToolPart } from '../messages/turn/chat-turns';

export function findTurnDiff(model: TurnModel | undefined, turn: string, key: string, bases: FileBases) {
  const lines: string[] = [];
  for (const slice of model?.slices.values() ?? []) {
    if (slice.turnKey !== turn) continue;
    for (const { part } of slice.work) {
      if (part.type !== 'tool-call' || part.isError || part.result === undefined) continue;
      const kind = toolKind(part.toolName);
      if (kind !== 'edit' && kind !== 'write') continue;
      const target = argText(asToolPart(part), 'file_path');
      if (!target || fileOpenPaths(target, bases).key !== key) continue;
      const { hunks } = resolveToolDiff(kind === 'edit' ? 'Edit' : 'Write', part.args, part.result);
      for (const hunk of hunks ?? []) lines.push(...hunk.lines);
    }
  }
  return lines.length ? lines.join('\n') : undefined;
}

export function previewExcerpt(content: string): string {
  const lines = content.slice(0, 3001).split('\n', 13);
  const excerpt = lines.slice(0, 12).join('\n').slice(0, 3000);
  return excerpt.length < content.length ? `${excerpt}\n…` : excerpt;
}
