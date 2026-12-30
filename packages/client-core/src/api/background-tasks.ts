import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from './http';
import type { createHttpClient } from './http';
import type { ClientAbortSignal, ClientFetch } from './http-port';

export interface BackgroundTaskOutput {
  text: string;
  /** The start is left out: the output is longer than the 1 MB the daemon sends. */
  truncated: boolean;
}

export function createBackgroundTasksApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'authHeaders' | 'request' | 'requestEmpty'>,
  fetchRaw: ClientFetch,
) {
  const path = (chatId: string) => `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/background-tasks`;

  async function listBackgroundTasks(chatId: string, signal?: ClientAbortSignal): Promise<BackgroundTask[]> {
    const data = await http.request<{ tasks: BackgroundTask[] }>('GET', path(chatId), undefined, signal);
    return data.tasks;
  }

  async function stopBackgroundTask(chatId: string, taskId: string): Promise<boolean> {
    try {
      const data = await http.request<{ warning?: string } | undefined>(
        'POST',
        `${path(chatId)}/${encodeURIComponent(taskId)}/kill`,
      );
      return Boolean(data?.warning);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        throw new ApiRequestError(
          'This work started before a restart, so it can’t be stopped here.',
          error.details,
          error.status,
          error.code,
        );
      }
      throw error;
    }
  }

  /** The main agent hears of it at once, unless `silent` says everything is being stopped. */
  function cancelDelegatedTask(chatId: string, taskId: string, { silent = false } = {}): Promise<void> {
    return http.requestEmpty(
      'POST',
      `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/delegated-tasks/${encodeURIComponent(taskId)}/cancel${silent ? '?silent=true' : ''}`,
    );
  }

  /** The most the daemon sends of one task's output. */
  const MAX_OUTPUT_BYTES = 1024 * 1024;

  async function readBackgroundTaskOutput(chatId: string, taskId: string): Promise<BackgroundTaskOutput> {
    const response = await fetchRaw(`${path(chatId)}/${encodeURIComponent(taskId)}/output?bytes=${MAX_OUTPUT_BYTES}`, {
      headers: http.authHeaders(),
    });
    if (response.status === 409) return { text: '', truncated: false };
    if (!response.ok) throw new Error(`Output request failed (${response.status})`);
    return { text: await response.text(), truncated: response.headers.get('x-output-truncated') === 'true' };
  }

  return { listBackgroundTasks, stopBackgroundTask, cancelDelegatedTask, readBackgroundTaskOutput };
}
