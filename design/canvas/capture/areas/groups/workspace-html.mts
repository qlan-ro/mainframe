import { parkPointer } from '../../seed.mts';
import type { CaptureState } from '../../types.mts';
import { fileBesideTree } from './workspace-seed.mts';

export const htmlFiles = {
  'usage.html': `<!doctype html>
<link rel="stylesheet" href="report.css">
<h1>Quota windows</h1>
<p>Atlas Web · Friday</p>
<h2>Session</h2>
<p>42% used · resets in 3 hours</p>
<h2>Weekly</h2>
<p>61% used · resets in 2 days</p>`,
  'report.css': 'body { font: 15px system-ui; margin: 32px } h2 { margin-top: 32px; font-size: 18px }',
};

export const htmlStates: CaptureState[] = [
  {
    id: 'viewer-html',
    caption: '**HTML.** Reload reads the saved report and its local stylesheet.',
    crop: [860, 0, 580, 640],
    setup: async ({ page }) => {
      await fileBesideTree(page, 'usage.html');
      await page.getByTestId('html-preview-frame').contentFrame().getByText('Quota windows').waitFor();
    },
  },
  {
    id: 'viewer-html-source',
    caption: '**Open source.** Edit the markup in a separate tab.',
    crop: [860, 0, 580, 640],
    setup: async ({ page }) => {
      await page.getByTestId('html-open-source').click();
      await page.getByTestId('editor-code').waitFor();
      await parkPointer(page);
    },
  },
];
