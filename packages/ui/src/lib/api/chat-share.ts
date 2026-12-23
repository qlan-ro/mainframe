import { createChatShareApi } from '@qlan-ro/mainframe-client-core/api/chat-share';
import * as http from './http';

export const chatShare = createChatShareApi(http);
