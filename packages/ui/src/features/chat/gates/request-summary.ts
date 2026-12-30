/** How a request names itself in one line, spelled out. */
import {
  artifactPermissionInput,
  describeArtifactCall,
} from '@qlan-ro/mainframe-client-core/transcript/tools/cards/artifact-call';
import { visibleLine, visibleName } from './visible-text';

const ARTIFACT_TOOL = 'Artifact';

/** Shells that run on this worker, whose name says no more than their command. */
export const SHELLS: ReadonlySet<string> = new Set(['Bash', 'command_execution']);

/** The row and details a request shows; `Artifact` needs translating. */
export function requestSummary(toolName: string, input: Record<string, unknown>) {
  if (toolName !== ARTIFACT_TOOL) {
    const file = input.file_path ?? input.notebook_path;
    const tool = visibleName(toolName);
    return { name: typeof file === 'string' ? `${tool}: ${visibleName(file)}` : tool, details: input };
  }
  const details = artifactPermissionInput(input);
  const { verb, label } = describeArtifactCall(details, '');
  return { name: visibleLine(label ? `${verb}: ${label}` : verb), details };
}
