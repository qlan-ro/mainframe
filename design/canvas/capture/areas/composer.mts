import { stub } from '../seed.mts';
import { examples } from './groups/composer-examples.mts';
import { addQuestions } from './groups/questions.mts';
import type { CaptureArea } from '../types.mts';
import { groups as input } from './groups/composer-input.mts';
import { groups as menus } from './groups/composer-menus.mts';
import { groups as focus } from './groups/composer-focus.mts';

const area: CaptureArea = {
  boards: [
    {
      file: 'Chat-Composer',
      title: 'Chat — composer',
      subtitle: 'The card, the strips above and below it, and what the toolbar shows in each state.',
      width: 2800,
    },
    {
      file: 'Chat-ComposerMenus',
      title: 'Chat — composer menus',
      subtitle: 'Everything that opens from the composer.',
      width: 2800,
    },
    {
      file: 'Chat-ComposerFlow',
      title: 'Chat — composer, from draft to stop',
      subtitle: 'One turn: send, queue or steer while it runs, stop it, send what was held.',
      width: 2800,
    },
    {
      file: 'Chat-ComposerSteer',
      title: 'Chat — steering with attachments',
      width: 2800,
    },
    {
      file: 'Chat-ComposerFocus',
      title: 'Chat — composer focus and gates',
      subtitle: 'The focused composer, and each request pinned above it.',
      width: 2800,
    },
  ],
  groups: [
    {
      board: 'Chat-Composer',
      launch: { suppressTour: false },
      before: (page) =>
        stub(page, /\/api\/provider-setup$/, [{ provider: 'claude', installed: true, account: 'signed-in' }]),
      states: [
        {
          id: 'first-run',
          caption: '**First run.** Write without a repository, create a project or join one.',
          wait: 1500,
        },
      ],
    },
    ...examples,
    ...input,
    ...menus,
    ...focus,
  ],
};

addQuestions(area, false);
export default area;
