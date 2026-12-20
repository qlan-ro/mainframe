// node design/canvas/proposals/projects-collab/build.mjs — writes Proposal-ProjectsBotsArtifacts.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { windowMarkup } from './markup/shell.mjs';
import { myWork, projectHome, tasks } from './markup/home.mjs';
import { library, artifact } from './markup/artifacts.mjs';
import { session, fresh } from './markup/session.mjs';
import { settings, account, noProject } from './markup/settings.mjs';
import { dialogs } from './markup/dialogs.mjs';
import { wizard } from './markup/wizard.mjs';
import { demoBar, persona, cloudLog } from './markup/demo.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '../../project/Proposal-ProjectsBotsArtifacts.dc.html');
const WIDTH = 2720;
const HEIGHT = 1240;
const read = (path) => readFileSync(join(HERE, path), 'utf8');
const css = ['theme', 'board', 'shell', 'parts', 'screens', 'desktop', 'journeys', 'composer', 'mention', 'surfaces', 'pocket'].map((n) => read(`css/${n}.css`)).join('').trim();
const logic = readdirSync(join(HERE, 'logic')).filter((f) => f.endsWith('.js')).sort().map((f) => read(`logic/${f}`)).join('\n').trim();

const screens = [myWork(), projectHome(), tasks(), library(), artifact(), session(), fresh(), settings(), account(), noProject()].join('\n');
const appWindow = (prefix) => windowMarkup(screens, dialogs(wizard())).replaceAll('{{P.', `{{${prefix}.`);

const side = (who, name, mac, prefix) => `<section class="side" data-side="${who}" aria-label="${name}">
${persona(name, mac, who)}
${appWindow(prefix)}
</section>`;

const body = `<main class="pc" data-mode="{{mode}}">
${demoBar()}
<div class="stage">
${side('james', 'James', 'James’s MacBook Pro', 'd')}
${side('olivia', 'Olivia', 'Olivia’s MacBook Air', 'm')}
</div>
${cloudLog()}
</main>`;

if (/\{\{P\./.test(body)) throw new Error('unprefixed window binding');
if (logic.includes('</script')) throw new Error('logic must not contain a closing script tag');

const props = JSON.stringify({ mode: { editor: 'enum', options: ['light', 'dark'], default: 'light' }, $preview: { width: WIDTH, height: HEIGHT } });

writeFileSync(OUT, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Projects, bots and artifacts · James and Olivia</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
${css}
</style>
</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${props}'>
${logic}
</script>
</body>
</html>
`);
console.log('wrote', OUT);
