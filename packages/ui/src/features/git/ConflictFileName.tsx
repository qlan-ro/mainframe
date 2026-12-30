import type { BranchListResult, ConflictFile } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';

type Branches = BranchListResult['operationBranches'];

function FileName({ path }: { path: string }) {
  const slash = path.lastIndexOf('/');
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <FadeLabel className="max-w-[75%] shrink-0 text-sm font-medium">{path.slice(slash + 1)}</FadeLabel>
      {slash > 0 && <FadeLabel className="text-xs text-muted-foreground">{path.slice(0, slash)}</FadeLabel>}
    </span>
  );
}

/** During a rebase git calls the branch you land on "ours", so the letters read the same in both. */
export function DeletedIn({ status, branches }: { status: string; branches: Branches }) {
  const branch = { DU: branches?.into, UD: branches?.from }[status];
  if (!branch) return null;
  return (
    <FadeLabel className="ml-auto max-w-[45%] shrink-0 text-xs text-muted-foreground">deleted in {branch}</FadeLabel>
  );
}

/** A conflicted file by name, and the branch that deleted it when one did. Lies in a flex row. */
export function ConflictFileName({ file, branches }: { file: ConflictFile; branches: Branches }) {
  return (
    <>
      <FileName path={file.path} />
      <DeletedIn status={file.status} branches={branches} />
    </>
  );
}
