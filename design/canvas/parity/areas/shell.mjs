import { prototypeWindow } from '../prototype-data.mjs';
import { P, PREFS, TABS, base, closeWorkspace } from './common.mjs';

const titleBar = [
  { id: 'title bar', p: "q('.titlebar')", a: "tid('title-bar')", box: ['x', 'y', 'width', 'height'], reach: 30, shallow: true },
  { id: 'usage capsule', p: "q('#capsule')", a: "tid('sidebar-usage')" },
  { id: 'search button', p: "q('#tsearch')", a: "tid('main-toolbar-search')" },
  { id: 'chat toggle', p: "q('#vchat')", a: "tid('surface-rail-chat')" },
  { id: 'workspace toggle', p: "q('#vcode')", a: "tid('surface-rail-workspace')" },
];
const sidebar = [
  { id: 'sidebar', p: "q('#side')", a: "q('[data-slot=sidebar]')", only: 'box' },
  { id: 'sidebar collapse', p: "q('#sbcollapse')", a: "tid('hide-sidebar-button')" },
  { id: 'new session', p: "q('.newrow')", a: "tid('sidebar-action-new-thread')" },
  { id: 'add project', p: "q('[data-id=addproj]')", a: "tid('project-add')" },
  ...['selected, running', 'running', 'needs you', 'plan waiting', 'idle', 'temporary', 'other project, running', 'yesterday', 'yesterday 2', 'yesterday 3', 'no project'].map((name, i) => ({
    id: `row ${i + 1}: ${name}`,
    p: `qa('.sr0')[${i}]`,
    a: `qa('[data-testid=sessions-row]')[${i}].querySelector('button')`,
  })),
];
const header = [
  { id: 'session header', p: "q('#head')", a: "tid('chat-header')" },
  { id: 'side chat toggle', p: "q('#head [data-id=side], #head #sidechat') ?? qa('#head button')[0]", a: "q('[data-testid^=side-chat-toggle]')" },
  { id: 'panel toggle', p: "q('#ptoggle')", a: "tid('right-column-toggle')" },
];

export default {
  id: 'shell',
  states: [
    {
      id: 'window',
      compareWindowText: true,
      title: 'Window, nothing hovered',
      ...base,
      scenario: {
        windowTranscript: prototypeWindow.turns,
        projectColors: prototypeWindow.projectColors,
        panelTaskTitles: true,
        earlierRows: 24,
      },
      proto: async (page) => {
        await base.proto(page);
        await page.addStyleTag({ content: '.lights i { visibility: hidden; }' });
      },
      app: async (page) => {
        await base.app(page);
        await page.evaluate(() => {
          for (const toggle of document.querySelectorAll('[data-testid^=chat-work-toggle-][aria-expanded=true]')) {
            toggle.click();
          }
          document.activeElement?.blur?.();
        });
      },
      pairs: [
        ...titleBar,
        ...sidebar,
        ...header,
        { id: 'compaction divider', p: "txt('#thread .div', 'Context compacted')", a: "tid('chat-compaction-pill')", transcript: true },
        { id: 'provider divider', p: "txt('#thread .div', 'Switched to')", a: "q('[data-testid^=chat-provider-switch-marker-]')", transcript: true },
        { id: 'work after compaction', p: "txt('#thread .wk', 'Worked for 41s')", a: "txt('[data-testid^=chat-work-header-]', 'Worked for 41s')", transcript: true },
        { id: 'reply before switch', p: "txt('#thread .ans', 'The docs confirm it')", a: "txt('[data-testid=chat-answer]', 'The docs confirm it')", transcript: true },
        { id: 'bottom strip', p: "q('.bstrip')", a: "tid('composer-bottom-strip')" },
        { id: 'transcript viewport', p: "q('#thread')", a: "tid('chat-thread-viewport')", only: 'box' },
        {
          id: 'last user message',
          transcript: true,
          p: "qa('#thread .bubble').at(-1)",
          a: "qa('[data-testid=chat-user-bubble]').at(-1)",
        },
        { id: 'last work header', p: "txt('#thread .wk', 'Worked for 1m 14s')", a: "txt('[data-testid^=chat-work-header-]', 'Worked for 1m 14s')", transcript: true, only: 'box' },
        {
          id: 'last assistant answer',
          transcript: true,
          p: "qa('#thread .ans').at(-1)",
          a: "qa('[data-testid=chat-answer]').at(-1)",
        },
        { id: 'panel card', p: "q('#spanel')", a: "tid('right-column')", only: 'box', optional: true },
      ],
      shot: true,
    },
    { id: 'sidebar', title: 'Sidebar', ...base, views: ['wide'], pairs: [], shot: { p: "q('#side')", a: "q('[data-slot=sidebar]')" } },
  ],
};
void P;
void PREFS;
void TABS;
void closeWorkspace;
