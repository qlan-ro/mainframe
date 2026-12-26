/** How a request names itself in one line. */
import {
  artifactPermissionInput,
  describeArtifactCall,
} from '@qlan-ro/mainframe-client-core/transcript/tools/cards/artifact-call';

const ARTIFACT_TOOL = 'Artifact';

/** The row and details a request shows; `Artifact` needs translating. */
export function requestSummary(toolName: string, input: Record<string, unknown>) {
  if (toolName !== ARTIFACT_TOOL) {
    return { name: typeof input.file_path === 'string' ? `${toolName}: ${input.file_path}` : toolName, details: input };
  }
  const details = artifactPermissionInput(input);
  const { verb, label } = describeArtifactCall(details, '');
  return { name: label ? `${verb}: ${label}` : verb, details };
}
