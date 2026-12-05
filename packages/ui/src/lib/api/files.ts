import { browserQuery } from './browser-query';
import { createFilesApi } from '@qlan-ro/mainframe-client-core/api/files';
import * as http from './http';
export type {
  FileResult,
  FileTreeEntry,
  SessionFile,
  SessionDiff,
  ViewFileResult,
  ResolvePathResult,
} from '@qlan-ro/mainframe-client-core/api/files';

export const {
  searchFiles,
  getFileTree,
  getSessionFiles,
  getSessionDiff,
  getProjectFile,
  getProjectFileBase64,
  getExternalFile,
  getFileForView,
  saveProjectFile,
  resolvePath,
  browseFilesystem,
  searchContent,
} = createFilesApi(http, browserQuery);
