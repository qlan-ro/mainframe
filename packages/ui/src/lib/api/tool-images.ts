import { createToolImagesApi } from '@qlan-ro/mainframe-client-core/api/tool-images';
import * as http from './http';
import { subscribeActiveDaemon } from '../daemon/active-daemon';

export const { getToolImage } = createToolImagesApi(http, subscribeActiveDaemon);
