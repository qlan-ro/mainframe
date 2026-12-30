import { createTagsApi } from '@qlan-ro/mainframe-client-core/api/tags';
import * as http from './http';
export type { TagPatch } from '@qlan-ro/mainframe-client-core/api/tags';

export const { listTags, createTag, updateTag, getChatTags, setChatTags } = createTagsApi(http);
