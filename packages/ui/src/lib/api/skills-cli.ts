import { browserFetch } from './browser-fetch';
import { createSkillsCliApi } from '@qlan-ro/mainframe-client-core/api/skills-cli';
import * as http from './http';

export const {
  getSkillsCliManifest,
  probeSkillsSource,
  installSkills,
  getSkillsCatalog,
  searchSkills,
  uninstallSkills,
} = createSkillsCliApi(http, browserFetch);

export { SkillsCliError } from '@qlan-ro/mainframe-client-core/api/skills-cli';
