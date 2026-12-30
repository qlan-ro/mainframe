import { browserFetch } from './browser-fetch';
import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import * as http from './http';

export const {
  getProjects,
  renameProject,
  removeProject,
  createProject,
  createNamedProject,
  getProjectFolders,
  setProjectFolders,
  setCloudLink,
} = createProjectsApi(http, browserFetch);
