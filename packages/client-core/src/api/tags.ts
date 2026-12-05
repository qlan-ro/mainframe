/**
 * Tag registry and chat-tag REST API helpers.
 * Routes: GET/POST /api/tags, PATCH/DELETE /api/tags/:name,
 *         GET/PUT /api/chats/:id/tags
 *
 * This is the ONE canonical tags.ts for the sessions feature.
 * All later phases import from here — never re-create it.
 */
import type { Tag, TagColor } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export interface TagPatch {
  rename?: string;
  color?: TagColor;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestNoContent'>;

export function createTagsApi(http: Http) {
  return { ...tagManagement(http), ...chatTags(http) };
}

function tagManagement(http: Http) {
  /**
   * Patch shape for updateTag.
   * color must be a TagColor (from the palette) — not an arbitrary string.
   */

  /** List all registered tags. */
  const listTags = (port: number): Promise<Tag[]> => http.request<Tag[]>('GET', `${http.apiBase(port)}/api/tags`);

  /**
   * Create a new tag. color is optional; when provided it must be a TagColor.
   * Tag names are lowercased server-side; real 400s are charset/length <2 or >24/reserved mf: prefix.
   */
  function createTag(port: number, name: string, color?: TagColor): Promise<Tag> {
    const body: { name: string; color?: TagColor } = { name };
    if (color !== undefined) body.color = color;
    return http.request<Tag>('POST', `${http.apiBase(port)}/api/tags`, body);
  }

  /**
   * Rename or recolor an existing tag.
   * Recolor is registry-only and does NOT cascade to chat.tags — callers must NOT
   * mirror it across loaded thread customs (only rename/delete cascade).
   */
  function updateTag(port: number, name: string, patch: TagPatch): Promise<Tag> {
    const body: TagPatch = {};
    if (patch.rename !== undefined) body.rename = patch.rename;
    if (patch.color !== undefined) body.color = patch.color;
    return http.request<Tag>('PATCH', `${http.apiBase(port)}/api/tags/${name}`, body);
  }

  /**
   * Delete a tag (cascades in SQLite but emits NO chat.updated events —
   * callers must mirror the removal across loaded thread customs client-side).
   * Route returns HTTP 204 with no body.
   */
  const deleteTag = (port: number, name: string): Promise<void> =>
    http.requestNoContent('DELETE', `${http.apiBase(port)}/api/tags/${name}`);

  return { listTags, createTag, updateTag, deleteTag };
}

function chatTags(http: Http) {
  /** Get the tag names applied to a chat. */
  const getChatTags = (port: number, chatId: string): Promise<string[]> =>
    http.request<string[]>('GET', `${http.apiBase(port)}/api/chats/${chatId}/tags`);

  /**
   * Replace the full tag set for a chat (PUT semantics — always send the complete desired set).
   * Tag names are lowercased server-side; the returned array reflects the stored names.
   * Daemon expects a wrapped body `{ tags: [...] }`, not a raw array.
   */
  const setChatTags = (port: number, chatId: string, tags: string[]): Promise<string[]> =>
    http.request<string[]>('PUT', `${http.apiBase(port)}/api/chats/${chatId}/tags`, { tags });

  return { getChatTags, setChatTags };
}
