import { createAttachmentsApi } from '@qlan-ro/mainframe-client-core/api/attachments';
import * as http from './http';
export type { UploadAttachmentItem, LoadedAttachment } from '@qlan-ro/mainframe-client-core/api/attachments';

export const { uploadAttachments, getAttachment, removeAttachment } = createAttachmentsApi(http);
