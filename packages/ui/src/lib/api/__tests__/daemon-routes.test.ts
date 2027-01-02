import { describe } from 'vitest';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { getSkills } from '../skills';
import { getAgents } from '../agents';
import * as launch from '../launch';
import * as remote from '../remote-access';
import * as settings from '../settings';
import * as skillsCli from '../skills-cli';
import { DELETE, GET, PORT, POST, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const L = '/api/projects/proj-1/launch';
const S = '/api/projects/proj%2Fone%20two/skills-cli';
const NULL_SOURCE = { name: 'no-source', scope: 'project', source: null, sourceType: null, skillPath: null };
const CATALOG_ENTRY = {
  source: 's',
  skillId: 'grill-me',
  name: 'grill-me',
  installs: 7,
  weeklyInstalls: null,
  isOfficial: false,
};
const SEARCH_ENTRY = { source: 's', skillId: 'playwright-cli', name: 'playwright-cli', installs: 1, isOfficial: null };

describe('daemon service routes', () => {
  itSendsRoutes([
    {
      name: 'getSkills encodes the adapter id and project path',
      call: () => getSkills(PORT, 'my:adapter', '/home/user/alpha'),
      url: '/api/adapters/my%3Aadapter/skills?projectPath=%2Fhome%2Fuser%2Falpha',
      init: GET,
      data: [],
    },
    {
      name: 'getAgents encodes the adapter id and project path',
      call: () => getAgents(PORT, 'my:adapter', '/home/user/alpha'),
      url: '/api/adapters/my%3Aadapter/agents?projectPath=%2Fhome%2Fuser%2Falpha',
      init: GET,
      data: [],
    },
    {
      name: 'fetchLaunchStatuses',
      call: () => launch.fetchLaunchStatuses(PORT, 'proj-1'),
      url: `${L}/status`,
      init: GET,
      data: { statuses: {} },
    },
    {
      name: 'fetchLaunchStatuses in a chat',
      call: () => launch.fetchLaunchStatuses(PORT, 'proj-1', 'chat-9'),
      url: `${L}/status?chatId=chat-9`,
      init: GET,
      data: { statuses: {} },
    },
    {
      name: 'fetchLaunchConfigs',
      call: () => launch.fetchLaunchConfigs(PORT, 'proj-1'),
      url: `${L}/configs`,
      init: GET,
      data: [{ name: 'dev' }],
    },
    {
      name: 'startLaunchConfig encodes the config name and says no saved chat asks',
      call: () => launch.startLaunchConfig(PORT, 'proj-1', 'dev server'),
      url: `${L}/dev%20server/start?unsentSession=true`,
      init: POST,
    },
    {
      name: 'startLaunchConfig in a chat',
      call: () => launch.startLaunchConfig(PORT, 'proj-1', 'dev', 'chat-5'),
      url: `${L}/dev/start?chatId=chat-5`,
      init: POST,
    },
    {
      name: 'stopLaunchConfig encodes the config name',
      call: () => launch.stopLaunchConfig(PORT, 'proj-1', 'dev server'),
      url: `${L}/dev%20server/stop`,
      init: POST,
    },
    {
      name: 'getTunnelStatus',
      call: () => remote.getTunnelStatus(PORT),
      url: '/api/tunnel/status',
      init: GET,
      data: { running: true, url: 'https://x', verified: true, pairing: true, waiting: false },
    },
    {
      name: 'startTunnel takes a missing save outcome as saved',
      call: () => remote.startTunnel(PORT, { token: 't', url: 'https://x' }),
      url: '/api/tunnel/start',
      init: send('POST', { token: 't', url: 'https://x' }),
      data: { url: 'https://x' },
      result: { url: 'https://x', saved: true },
    },
    {
      name: 'startTunnel reports a config the daemon could not save',
      call: () => remote.startTunnel(PORT),
      url: '/api/tunnel/start',
      init: send('POST', {}),
      data: { url: 'https://x', saved: false, saveError: 'disk full' },
    },
    {
      name: 'stopTunnel takes an older empty answer as saved',
      call: () => remote.stopTunnel(PORT, { clearConfig: true }),
      url: '/api/tunnel/stop',
      init: send('POST', { clearConfig: true }),
      result: { saved: true },
    },
    {
      name: 'stopTunnel reports a config the daemon could not save',
      call: () => remote.stopTunnel(PORT),
      url: '/api/tunnel/stop',
      init: send('POST', {}),
      data: { saved: false, saveError: 'disk full' },
    },
    {
      name: 'getTunnelConfig',
      call: () => remote.getTunnelConfig(PORT),
      url: '/api/tunnel/config',
      init: GET,
      data: { hasToken: true, url: null },
    },
    {
      name: 'generatePairingCode',
      call: () => remote.generatePairingCode(PORT),
      url: '/api/auth/pair',
      init: send('POST', {}),
      data: { pairingCode: 'ABC123' },
    },
    {
      name: 'getDevices',
      call: () => remote.getDevices(PORT),
      url: '/api/auth/devices',
      init: GET,
      data: [{ deviceId: 'd1' }],
    },
    {
      name: 'removeDevice uses the JSON envelope',
      call: () => remote.removeDevice(PORT, 'd1'),
      url: '/api/auth/devices/d1',
      init: DELETE,
    },
    {
      name: 'getProviderSettings',
      call: () => settings.getProviderSettings(PORT),
      url: '/api/settings/providers',
      init: GET,
      data: { claude: { defaultModel: 'opus' } },
    },
    {
      name: 'updateProviderSettings',
      call: () => settings.updateProviderSettings(PORT, 'claude', { defaultEffort: 'high' }),
      url: '/api/settings/providers/claude',
      init: send('PUT', { defaultEffort: 'high' }),
    },
    {
      name: 'getGeneralSettings',
      call: () => settings.getGeneralSettings(PORT),
      url: '/api/settings/general',
      init: GET,
      data: GENERAL_DEFAULTS,
    },
    {
      name: 'updateGeneralSettings sends a deep-partial patch unchanged',
      call: () => settings.updateGeneralSettings(PORT, { notifications: { chat: { taskComplete: false } } }),
      url: '/api/settings/general',
      init: send('PUT', { notifications: { chat: { taskComplete: false } } }),
    },
    {
      name: 'updateGeneralSettings sends only the idle compaction toggle',
      call: () => settings.updateGeneralSettings(PORT, { idleCompaction: { enabled: true } }),
      url: '/api/settings/general',
      init: send('PUT', { idleCompaction: { enabled: true } }),
    },
    {
      name: 'getConfigConflicts unwraps the conflicts',
      call: () => settings.getConfigConflicts(PORT, 'claude'),
      url: '/api/adapters/claude/config-conflicts',
      init: GET,
      data: { conflicts: ['permissionMode'] },
      result: ['permissionMode'],
    },
    {
      name: 'getSkillsCliManifest for an adapter accepts null source fields',
      call: () => skillsCli.getSkillsCliManifest('proj/one two', 'claude'),
      url: `${S}/manifest?adapterId=claude`,
      init: GET,
      data: { status: 'available', entries: [NULL_SOURCE] },
    },
    {
      name: 'getSkillsCliManifest resolves an unavailable manifest',
      call: () => skillsCli.getSkillsCliManifest('proj/one two'),
      url: `${S}/manifest`,
      init: GET,
      data: { status: 'unavailable', executable: 'skills', packageRunner: 'npx skills' },
    },
    {
      name: 'probeSkillsSource accepts a null description',
      call: () => skillsCli.probeSkillsSource('proj/one two', 'owner/repo', 'claude'),
      url: `${S}/probe`,
      init: send('POST', { source: 'owner/repo', adapterId: 'claude' }),
      data: { status: 'probed', skills: [{ name: 'bare-name', description: null }] },
    },
    {
      name: 'installSkills',
      call: () => skillsCli.installSkills('proj/one two', 'owner/repo', ['a', 'b'], 'project', 'claude'),
      url: `${S}/install`,
      init: send('POST', { source: 'owner/repo', skills: ['a', 'b'], scope: 'project', adapterId: 'claude' }),
      data: null,
      result: undefined,
    },
    {
      name: 'uninstallSkills',
      call: () => skillsCli.uninstallSkills('proj/one two', ['a'], 'global', 'claude'),
      url: `${S}/uninstall`,
      init: send('POST', { skills: ['a'], scope: 'global', adapterId: 'claude' }),
      data: null,
      result: undefined,
    },
    {
      name: 'getSkillsCatalog accepts an entry without sparkline',
      call: () => skillsCli.getSkillsCatalog(),
      url: '/api/skills-cli/catalog',
      init: GET,
      data: { status: 'available', entries: [CATALOG_ENTRY] },
    },
    {
      name: 'getSkillsCatalog resolves an unavailable catalog',
      call: () => skillsCli.getSkillsCatalog(),
      url: '/api/skills-cli/catalog',
      init: GET,
      data: { status: 'unavailable' },
    },
    {
      name: 'searchSkills encodes the query and keeps an unknown official flag',
      call: () => skillsCli.searchSkills('code review'),
      url: '/api/skills-cli/search?q=code%20review',
      init: GET,
      data: { entries: [SEARCH_ENTRY] },
      result: [SEARCH_ENTRY],
    },
  ]);
});
