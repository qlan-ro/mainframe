import { expect, it } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { useSetupAdvisor, type AdvisorSection } from '../use-setup-advisor';

// `onClick={openSheet}` hands a click event over as the section (spec Decision 24).
const CLICK_EVENT = { type: 'click', target: {}, preventDefault: () => {} };

it.each<[string, AdvisorSection, unknown, AdvisorSection]>([
  ['a bare first open starts on recommendations', 'recommendations', undefined, 'recommendations'],
  ['a bare reopen resumes the last section', 'skills', undefined, 'skills'],
  ['an explicit section wins', 'recommendations', 'skills', 'skills'],
  ['a click event is not a section', 'skills', CLICK_EVENT, 'recommendations'],
  ['an unknown name is not a section', 'skills', 'nonsense', 'recommendations'],
])('openSheet shows the advisor rail view — %s', (_case, last, asked, section) => {
  useSetupAdvisor.setState({ section: last, projectId: 'picked-before' });
  useUiPrefs.setState({ sidebarView: 'chats' });

  useSetupAdvisor.getState().openSheet(asked);

  expect(useUiPrefs.getState().sidebarView).toBe('advisor');
  // Opened from a session, so back to that session's project.
  expect(useSetupAdvisor.getState()).toMatchObject({ section, projectId: null });
});
