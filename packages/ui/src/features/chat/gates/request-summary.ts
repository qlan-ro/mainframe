/** How a request names itself in one line. */
import {
  artifactPermissionInput,
  describeArtifactCall,
} from '@qlan-ro/mainframe-client-core/transcript/tools/cards/artifact-call';

const ARTIFACT_TOOL = 'Artifact';
const CODEX_EDIT_TOOL = 'file_change';
const CODEX_EDIT_VERBS: Record<string, string> = { add: 'Create', delete: 'Delete' };

interface CodexChange {
  path?: string;
  kind?: { type?: string; move_path?: string | null };
}

/** What a Codex edit does to each file it names. */
function codexEdits(input: Record<string, unknown>): string[] {
  const changes: CodexChange[] = Array.isArray(input.changes) ? input.changes : [];
  return changes
    .filter(({ path }) => typeof path === 'string')
    .map(({ path, kind }) => {
      if (kind?.move_path) return `Move: ${path} → ${kind.move_path}`;
      return `${CODEX_EDIT_VERBS[kind?.type ?? ''] ?? 'Edit'}: ${path}`;
    });
}

/** The row and details a request shows; `Artifact` and Codex edits need translating. */
export function requestSummary(toolName: string, input: Record<string, unknown>) {
  if (toolName === CODEX_EDIT_TOOL) {
    return { name: codexEdits(input).join(', ') || 'Edit files', details: input };
  }
  if (toolName !== ARTIFACT_TOOL) {
    return { name: typeof input.file_path === 'string' ? `${toolName}: ${input.file_path}` : toolName, details: input };
  }
  const details = artifactPermissionInput(input);
  const { verb, label } = describeArtifactCall(details, '');
  return { name: label ? `${verb}: ${label}` : verb, details };
}
