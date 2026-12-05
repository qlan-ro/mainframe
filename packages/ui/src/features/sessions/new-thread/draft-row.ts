export interface DraftRowModel {
  newThreadId: string;
  projectId: string | null;
}

export function draftRowVisible(model: DraftRowModel | null, projectIds: ReadonlySet<string>): boolean {
  if (model == null) return false;
  return model.projectId == null || projectIds.size === 0 || projectIds.has(model.projectId);
}
