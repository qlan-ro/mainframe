import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/accumulated-item';
import {
  convertAcpItems as convertItems,
  TranscriptConverter as CoreTranscriptConverter,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/convert-acp-item';
import { normalizeMessages } from './aui-bridge';

export class TranscriptConverter extends CoreTranscriptConverter {
  constructor() {
    super(normalizeMessages);
  }
}

export function convertAcpItems(items: readonly AccumulatedItem[], createdAtFor: (id: string) => Date) {
  return convertItems(items, createdAtFor, normalizeMessages);
}
