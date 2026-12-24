/**
 * Private drafts an agent saves with the `mainframe` MCP server's
 * `artifact_create` tool. The daemon takes the project and the chat from the
 * calling session; the result names only the draft, which a client opens in
 * the chat's own project.
 */
import { z } from 'zod';
import { parseToolResultObject } from './mcp-tool-result.js';

/** The tool's name as both adapters report it in the transcript. */
export const ARTIFACT_CREATE_TOOL = 'mcp__mainframe__artifact_create';

/** Writes a new revision of a draft. Its result has the same shape as `artifact_create`'s. */
export const ARTIFACT_UPDATE_TOOL = 'mcp__mainframe__artifact_update';

/** What `artifact_create` and `artifact_update` return. */
export const ArtifactCreateResultSchema = z.object({
  artifactId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  title: z.string().min(1),
  revision: z.number().int().positive(),
});
export type ArtifactCreateResult = z.infer<typeof ArtifactCreateResultSchema>;

/** The saved draft in an `artifact_create` or `artifact_update` result's text, or null for anything else. */
export function parseArtifactCreateResult(text: string): ArtifactCreateResult | null {
  return parseToolResultObject(text, ArtifactCreateResultSchema);
}
