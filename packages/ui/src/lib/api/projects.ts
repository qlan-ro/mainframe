import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import * as http from './http';

export const { getProjects, removeProject, createProject } = createProjectsApi(http, (url, init) =>
  fetch(url, init as RequestInit),
);
