import { MEASURED_EXCEPTIONS } from './measured-exceptions.mjs';

// What each remaining difference is. The first rule that matches a row names its
// class; a row no rule matches is OPEN and fails the report.
//
// SPEC   DECISIONS.md or DESIGN.md says otherwise than the prototype: the row is quoted
// DATA   the two sides show other content
// PROTO  the prototype's own stand-in or slip, not a design
// APP    only the running app can tell
//
// A rule matches when every field it names matches the row: a string is equal, a
// regular expression tests. `area`, `state`, `view`, `theme`, `el`, `part`, `prop`,
// `proto` and `app` are the row's fields.
const ANY = /./;
const SHIFT = /^(x|y|y \(middle\)|width|height|right edge|visible width)$/;

const OWNER = 'Owner, 25 Nov: pickers and behaviour as the old app.';

export const RULES = [
  ...MEASURED_EXCEPTIONS,
  { area: 'transcript', state: /^(cron-create|cron-list|exit-worktree|notification)$/, el: 'event marker', part: 'text “·”', prop: 'only in app', cls: 'PROTO', why: 'The comparator reads text nodes. The prototype draws the same receipt separator in .mkv::before and MarkerPill renders its separator as aria-hidden text.' },
  { area: 'transcript', state: 'truncated', el: 'tool row', part: 'text “exit 1 · 3.1s”', prop: 'content', proto: 'exit 1 · 3.1s', app: 'failed · 3.1s', cls: 'APP', why: 'The app row has a failed outcome and elapsed time. The fixture supplies no recorded numeric exit code for its truncated result.' },
  { area: 'transcript', state: 'dynamic', el: 'tool body', part: /^text “(?:A Codex dynamic tool \(|namespace__tool|\) has no card of its own and uses this row\.)”$/, prop: 'missing in app', cls: 'PROTO', why: 'The prototype adds a sample explanation of dynamic tools above the response. CallBody renders the actual arguments and result.' },
  { area: 'transcript', state: 'dynamic', el: 'tool body', part: /^text “(?:Arguments|Result|2 pages: rate-limits\.md, usage\.md|\{ "query": "rate limit windows" \})”$/, prop: 'y (middle)', delta: 28, cls: 'PROTO', why: 'The explanatory sample caption contributes 28 px before both sections in the prototype.' },
  { area: 'transcript', state: 'dynamic', el: 'tool body', part: 'box', prop: 'height', delta: 28, cls: 'PROTO', why: 'The extra sample caption is 28 px. Both measured Arguments and Result sections have the same height.' },
  { area: 'transcript', state: 'edit', el: 'tool row', part: /^(?:text “\+8”|text “−4”)$/, prop: 'content', cls: 'DATA', why: 'The edit fixture reports three additions and two removals, while the prototype samples eight additions and four removals.' },
  { area: 'transcript', state: 'edit', el: 'tool body', part: 'box', prop: 'height', delta: 28, cls: 'DATA', why: 'A 28 px disclosure follows the longer prototype diff. The app renders all lines in this fixture.' },
  { area: 'transcript', state: 'edit', el: 'tool body', part: 'text “-”', prop: 'content', proto: '-', app: '−', cls: 'PROTO', why: 'DiffBody renders the typographic minus sign for a removed line. The prototype types an ASCII hyphen.' },
  { area: 'transcript', state: 'read', el: 'tool body', part: 'box', prop: 'height', delta: 23, cls: 'APP', why: 'The 23 px prototype footer reports the file’s total line count. The read result has numbered lines but no total.' },
  { area: 'transcript', state: 'list', el: 'tool row', part: 'text “14 entries”', prop: /^(content|x)$/, cls: 'DATA', why: 'The fixture carries three output lines. The longer sample count changes the receipt width and position.' },
  { area: 'transcript', state: 'write', el: 'tool row', part: 'text “new · 24 lines”', prop: /^(content|x)$/, cls: 'DATA', why: 'The fixture writes eight lines. The sample writes 24, widening the right-aligned receipt.' },
  { area: 'transcript', state: 'grouped exploration', el: 'exploration steps', part: /^icon (?:[89]|1[0-4]) at .*12×12$/, prop: 'only in app', cls: 'SPEC', why: 'T1b says “every row opens”. The fixture has result text on each exploration step, so the app draws disclosure chevrons.' },
  { area: 'transcript', state: /^(approval command|running command|terminal states)$/, el: /^(approval|running|no-result|stopped) command$/, part: /^icon 2 at .*12×12$/, prop: 'only in app', cls: 'SPEC', why: 'T1b says “every row opens”. The app draws disclosure chevrons on these command rows and the prototype status sample omits them.' },
  { area: 'overlays', state: /^focus-/, part: 'box', prop: /^border (?:top|right|bottom|left)$/, proto: 'none', app: /^2px #(?:0b6fdc|3d9bff)$/, cls: 'SPEC', why: 'DESIGN.md prescribes a 2 px visible keyboard focus line. The app draws it inset so the sidebar’s clipped row keeps its outline.' },
  { area: 'new-session', el: 'draft strip', part: 'text “mainframe-ui”', prop: /^(size|color|weight)$/, cls: 'SPEC', why: 'The owner kept the new-session project picker. WelcomeProjectPicker retains its project label and project ink.' },
  { area: 'new-session', state: 'project-menu', el: 'menu', part: 'icon 4', prop: 'colour', cls: 'SPEC', why: 'The owner kept the new-session project picker. This is its existing option icon.' },

  { area: 'composer', el: /^(bottom strip|worktree, hovered)$/, part: 'text “from main”', prop: 'missing in app', cls: 'APP', why: 'K8: “a chat doesn’t record its base”. The strip uses its recorded branch; adding a source label needs a base-branch field.' },
  { area: 'composer', state: /^(text|files|captures|quotes)$/, el: 'card', part: /^inner box (?:2|5|9|11)$/, prop: 'fill', proto: '#0a84ff', app: /^#(?:0063cc|0a6fd6)$/, cls: 'SPEC', why: 'DESIGN.md requires 4.5:1 for text. White on system blue is 3.65:1; accent-fill gives 5.74:1 light and 4.93:1 dark.' },
  { area: 'workspace', state: 'code-files', el: 'files header', part: /^icon 2 at /, prop: 'only in app', cls: 'SPEC', why: 'FileTree keeps its Refresh action in the header. The prototype has no corresponding control.' },
  { area: 'workspace', state: 'preview', el: 'workspace tab 1', part: 'icon 2', prop: /^(glyph|colour|filled)$/, cls: 'SPEC', why: 'W7 keeps “the per-tab Stop for launched processes”. The app has Stop and Close where the sample has only Close.' },
  { area: 'gates', state: /^(permission|permission-details)$/, el: 'gate', part: 'text “cargo test *”', prop: /^(family|color)$/, app: /^(?:-apple-system|#5c5c61|#aeaeb4)$/, cls: 'PROTO', why: 'The geometry matcher paired the sample rule with the app’s destination copy. PermissionOptions renders the actual Bash(cargo test *) rule in a mono code element.' },
  { area: 'transcript', state: 'work collapsed', el: 'work header', part: 'text “1 failed, retried”', prop: 'content', proto: '1 failed, retried', app: '2 failed', cls: 'DATA', why: 'The fixture reports two failed calls and supplies no matching successful retry. T1b groups a failure as retried only after the same call succeeds.' },
  { area: 'transcript', state: 'work collapsed', el: 'work header', part: 'text “1 failed, retried”', prop: 'color', app: /^#(?:b04466|e48aa3)$/, cls: 'SPEC', why: 'S6 states “Failed work is muted rose”. The fixture still has unresolved failures.' },
  { area: 'transcript', state: 'work collapsed', el: 'work header', part: 'text “1 failed, retried”', prop: 'x', delta: -42.63, cls: 'DATA', why: 'The counters right-align; “2 failed” is 42.63 px narrower than the sample’s retry receipt.' },
  { area: 'transcript', state: 'read', el: 'tool body', part: 'text “Lines 8 to 15 of 62”', prop: 'missing in app', cls: 'APP', why: 'ReadBody parses numbered lines from output. The result carries no total-line count and cannot prove the sample’s 62.' },
  { area: 'transcript', state: 'write', el: 'tool body', part: 'text “Show all 24 lines”', prop: 'missing in app', cls: 'DATA', why: 'The fixture has eight source lines, all visible. The sample shows a 24-line file and a disclosure.' },
  { area: 'transcript', state: 'edit', el: 'tool body', part: 'text “Show 7 more lines”', prop: 'missing in app', cls: 'DATA', why: 'The fixture’s diff hunks are already rendered in full; the prototype adds a disclosure for its longer sample.' },
  { area: 'transcript', state: 'truncated', el: 'tool body', part: 'text “Show all 14 lines”', prop: 'missing in app', cls: 'APP', why: 'The truncated result carries fullBytes, not a full line count. ToolResultExpand fetches the rest on demand.' },
  { area: 'transcript', state: 'truncated', el: 'tool body', part: 'text “Show full output · 9 KB”', prop: 'only in app', cls: 'DATA', why: 'The fixture carries fullBytes=9000; ToolResultExpand displays the available byte count.' },
  { area: 'transcript', state: 'bash', el: 'tool body', part: /^text “(?:\$|cargo test -p mainframe-quota codex)”$/, prop: 'only in app', cls: 'SPEC', why: 'TerminalBody preserves the exact original shell command and prompt when present. The sample begins with stdout.' },

  { area: 'shell', state: 'window', el: /^(title bar|usage capsule)$/, part: /^inner box [12]$/, prop: 'x', delta: 1, cls: 'SPEC', why: 'S1 keeps the app capsule. UsageCapsule puts 6 px before its separator dot; the prototype .capsule uses 7 px.' },
  { area: 'shell', state: 'window', el: 'title bar', part: /^inner box [34]$/, prop: 'x', delta: -0.52, cls: 'SPEC', why: 'S1 keeps the app capsule. UsageCapsule reserves account cycle dots and flexes the leading text lane, whereas the prototype distributes space without those dots.' },
  { area: 'shell', state: 'window', el: 'row 9: yesterday 2', part: 'text “Trace how ask_agent picks its worktree”', prop: 'visible width', delta: 1.06, cls: 'SPEC', why: 'The retained sidebar row allocates 181 px to the clipped title. The old-app row uses its own trailing status and action lane.' },

  { area: 'shell', state: 'window', el: 'bottom strip', part: 'text “from main”', prop: 'missing in app', cls: 'APP', why: 'K8 records that a chat has no base branch field.' },
  { area: 'shell', state: 'window', el: 'bottom strip', part: /^text “(?:·|feat\/quota-reset)”$/, prop: /^(x|width)$/, cls: 'SPEC', why: 'K8 keeps the branch manager as its own control. The prototype renders an inline separator and branch in the worktree button.' },
  { area: 'shell', state: 'window', el: 'transcript viewport', part: 'box', prop: 'height', delta: -215, cls: 'SPEC', why: 'The app scroll container includes the sticky 215 px composer footer. The prototype composer is outside its scroller.' },
  { area: 'shell', state: 'window', el: 'work after compaction', part: /^text “fetched 1 page/, prop: 'content', cls: 'SPEC', why: 'The owner retains the app’s folded summary category order and counts (T1).' },
  { area: 'shell', state: 'window', el: 'provider divider', part: /^(text “Switched to Mock CLI B|icon 1$|inner box [12]$)/, prop: /^(content|x|width)$/, cls: 'SPEC', why: 'T1 specifies “context handed off”. Its different label recenters the glyph and resizes the adjacent rules.' },

  { area: 'shell', state: 'window', el: 'add project', part: 'box', prop: 'y', delta: 5.31, cls: 'SPEC', why: OWNER + ' The button belongs to the restored scope strip.' },
  { area: 'new-session', state: 'project-menu', el: 'menu', prop: /^(height|width|x|y|y \(middle\)|content|missing in app|only in app)$/, cls: 'SPEC', why: OWNER },
  { area: 'composer', state: 'model-menu', el: 'menu', part: /models/, prop: 'only in app', cls: 'SPEC', why: OWNER },
  { area: 'workspace', el: 'empty list', part: /View changes|Recent|No launch configs found/, prop: /^(content|missing in app|only in app)$/, cls: 'SPEC', why: OWNER },
  { area: 'transcript', state: 'workflow row', part: 'text “3 agents · 1m 12s”', prop: /^(content|x)$/, cls: 'SPEC', why: OWNER },
  { area: 'transcript', state: 'workspace agent body', part: 'text “Agent · code-reviewer”', prop: 'content', cls: 'SPEC', why: OWNER },
  { area: 'new-session', el: 'draft strip', part: /project|mainframe-ui|No project/i, prop: /^(content|missing in app|only in app|x|width)$/, cls: 'SPEC', why: OWNER },
  { area: 'shell', el: 'usage capsule', part: /5-hour|5h|Weekly|Week/, prop: /^(content|x|width|truncated|visible width)$/, cls: 'SPEC', why: OWNER },
  { area: 'transcript', state: 'image', el: 'tool row', part: /^text “image(?: · 1280×800)?”$/, prop: /missing in app|only in app/, cls: 'SPEC', why: OWNER },
  { area: 'transcript', state: 'image', el: 'tool body', part: 'text “screenshot-capsule.png”', prop: 'missing in app', cls: 'SPEC', why: OWNER + ' The app names the file in the row and keeps the original preview contents.' },
  { area: 'transcript', state: 'browser-image', el: 'tool body', part: 'text “localhost:5173 · 1280×800”', prop: 'missing in app', cls: 'SPEC', why: OWNER },
  { area: 'transcript', state: 'generated-image', part: /“usage capsule icon, flat, 3 sizes”|“Prompt: a flat usage-capsule icon in three sizes”|“1024×1024 PNG”/, prop: 'missing in app', cls: 'SPEC', why: OWNER },
  { area: 'transcript', state: /^(image|browser-image|generated-image)$/, el: 'tool body', part: /icon 1 at .*16×16/, prop: 'missing in app', cls: 'PROTO', why: 'Prototype line 1173 draws a placeholder image glyph; the app draws the returned image bytes.' },
  { area: 'transcript', state: 'workspace agent body', view: 'small', part: /^(box|inner box 1)$/, prop: 'width', proto: '319', app: '320', cls: 'SPEC', why: 'W4: “never under 320 px”. The prototype computes a 320 px workspace at line 1520 and takes its border out of that width.' },
  { area: 'transcript', state: 'workspace agent body', part: /^icon [56] at .*12×12$/, prop: 'only in app', cls: 'SPEC', why: 'T1b: “every row opens”. The fixture’s search and read both return text; the sample steps at prototype line 1551 provide only receipts.' },
  { area: 'transcript', state: 'workspace agent body', part: 'text “Review the quota reset diff”', prop: 'truncated', cls: 'SPEC', why: 'W8: the header shows the running status and Stop. Prototype line 1554 uses elapsed time and an unstyled Stop, leaving a wider title lane.' },
  { area: 'transcript', state: 'workspace agent body', part: 'text “Running”', prop: /^(x|y \(middle\)|width|size|color)$/, cls: 'SPEC', why: 'W8 specifies “running”, so the app has both the header label and the command verb. The text matcher pairs the prototype verb with the header label.' },
  { area: 'transcript', el: /^(workflow row|workspace agent body)$/, part: /^text/, prop: 'x', cls: 'PROTO', why: 'Prototype line 1909 places a 1 px screen-reader status within the row flex layout, adding its width and an 8 px gap before the verb.', delta: 9 },
  { area: 'transcript', el: /^delegated row [1-3]$/, part: /Check the mobile capsule|Write the weekly-window crate test|Update the changelog for v2.15.1|to Claude|to Codex/, prop: /^(x|truncated|visible width)$/, view: 'small', cls: 'SPEC', why: 'T1c: “Stop sits at the end of a live row, left of ‘Open in workspace’, in the same 24 px action.” The extra button reduces the title lane and moves the provider at this width.' },
  { area: 'new-session', state: /^(empty|worktree|temporary)$/, el: 'draft strip', part: /^(text “(?:main|New worktree|from|Temporary)”|icon [1-4]|inner box [12])/, prop: /^(x|missing in app|only in app)$/, cls: 'SPEC', why: OWNER + ' The chip replaces the folder sample and moves the adjacent branch control 6.07 px left.' },
  { area: /^(shell|overlays)$/, state: /^(window|hover-group|filter-on)$/, el: /^(group |row )/, prop: /^y(?: \(middle\))?$/, cls: 'SPEC', why: OWNER + ' Restoring the scope strip moves the rows below it 2.63 px up.', delta: 2.63 },
  { area: /^(shell|overlays)$/, state: /^(window|hover-usage capsule|collapsed)$/, el: /^(title bar|usage capsule(?:, hovered)?)$/, part: /^text “(?:Week|42%|3d 2h)”$/, prop: /^(content|x)$/, cls: 'SPEC', why: OWNER + ' “Weekly” is wider and moves the readings that follow it.' },
  { area: 'shell', state: 'window', el: 'title bar', part: /^inner box [67]$/, prop: /^(x|width|fill|radius)$/, cls: 'SPEC', why: OWNER + ' “Weekly” moves the bar. Its fill child and track share the new origin and the comparator swaps their indices.' },
  { area: /^(shell|overlays)$/, state: /^(window|hover-usage capsule|collapsed)$/, el: /^usage capsule(?:, hovered)?$/, part: /^inner box [23]$/, prop: /^(x|width|fill|radius)$/, cls: 'SPEC', why: OWNER + ' “Weekly” moves the bar. Its fill child and track share the new origin and the comparator swaps their indices.' },
  { area: 'transcript', state: 'browser-image', el: 'tool body', part: /^(box|inner box [123] )/, prop: /^(height|missing in app|only in app)$/, cls: 'SPEC', why: OWNER + ' The restored MCP tool-name block adds 53 px and a 6 px gap before the 240 × 150 preview.' },
  { area: 'transcript', state: 'generated-image', el: 'tool body', part: /^(box|inner box 1)$/, prop: /^(height|y)$/, cls: 'SPEC', why: OWNER + ' The prototype inserts the 28 px prompt line before the image. The app keeps the generated-image row and surrounding prose separate.' },
  { area: 'transcript', state: 'workspace agent body', view: /^(mid|small)$/, part: /^text “(?:Searched|Read|"useQuota"|in mobile\/src|6 matches|mobile\/src\/quota\/capsule.tsx|48 lines|12s)”$/, prop: /^(x|visible width|truncated|only in app)$/, cls: 'PROTO', why: 'Prototype line 1909 places the 1 px screen-reader status in the flex layout. It adds a gap, shrinks alongside the target, and clips text at narrow widths. The 1 px width mismatch adds to the receipt offsets under W4.' },
  { area: 'transcript', state: 'delegated', el: /^delegated row [245]$/, part: /^text “(?:running · 1m 04s|completed · 2m 10s|failed · 38s)”$/, prop: /^(content|x)$/, cls: 'SPEC', why: OWNER + ' The original receipt gives the status. Adding timing would widen it and move its start.' },
  { area: 'transcript', state: 'delegated', view: 'small', el: 'delegated row 4', part: /Review the quota reset diff|to Claude/, prop: /^(x|truncated|visible width)$/, cls: 'SPEC', why: OWNER + ' The original completed receipt has no duration, freeing space for the title.' },
  { area: 'transcript', state: 'delegated', view: 'small', el: /^delegated row [24]$/, part: 'text “Delegated”', prop: 'x', cls: 'PROTO', why: 'Prototype line 1909 places a 1 px screen-reader status within the row. It shrinks along with the target, so its displacement is slightly under 9 px.' },
  { area: 'composer', state: 'perm-menu', el: 'menu', part: /^(box|text “(?:Edits applied, commands ask|The agent decides what needs approval)”|icon 1)$/, prop: /^(width|content|x)$/, cls: 'SPEC', why: OWNER + ' The original descriptions widen the menu by 33.11 px and move the trailing check with its right edge.' },
  { area: 'transcript', state: 'search', el: 'tool row', part: 'text “8 results”', prop: 'missing in app', cls: 'SPEC', why: OWNER + ' The original app does not turn the returned text into a count.' },
  { area: 'transcript', state: 'search', el: 'tool body', part: /^(box|inner box [12])/, prop: /^(height|missing in app|only in app)$/, cls: 'SPEC', why: OWNER + ' The original app keeps the raw search output, whose long lines wrap at the narrow width. The prototype draws three structured cards.' },
  { area: 'transcript', state: /^(mcp|error)$/, el: 'tool row', part: 'text “on GitHub”', prop: /^(content|width)$/, cls: 'SPEC', why: OWNER + ' The app retains the original humanized “Github” server name.' },
  { area: 'transcript', state: /^(mcp|error)$/, el: 'tool body', part: /^text/, prop: 'y (middle)', cls: 'SPEC', why: OWNER + ' The Tool section takes 53 px plus a 1 px separator before Arguments and Result.', delta: -54 },
  { area: 'transcript', state: /^(mcp|error)$/, el: 'tool body', part: /^(box|inner box [1-5])/, prop: /^(height|missing in app|only in app)$/, cls: 'SPEC', why: OWNER + ' Restoring the Tool name adds 54 px and changes the box matcher’s indices.' },
  { area: 'transcript', state: 'enter-worktree', el: 'event marker', part: 'box', prop: 'width', cls: 'SPEC', why: OWNER + ' The source name takes priority over the returned branch; the shorter label reduces the pill width.' },
  { area: 'workspace', state: 'diff', el: 'diff header', part: /^text “(?:quota.rs|crates\/quota\/src|\+6|−1|2 changes)”$/, prop: /^(x|missing in app|only in app)$/, cls: 'SPEC', why: OWNER + ' The original icon leads the file name, and a change count occupies the stats lane.' },
  { area: 'transcript', state: 'bash', el: 'tool body', prop: /^(height|y \(middle\))$/, cls: 'SPEC', why: OWNER + ' The original terminal prints the command before its output, adding one 19 px line.', delta: -19 },
  { area: 'workspace', state: 'add-menu', el: 'menu', prop: /^(height|y|y \(middle\))$/, cls: 'SPEC', why: OWNER + ' The original New tab heading adds 27.67 px above the same entries.', delta: -27.67 },
  { area: 'workspace', state: 'add-menu', el: 'menu', part: /^text “(?:preview|process)”$/, prop: 'y (middle)', cls: 'SPEC', why: OWNER + ' The New tab label moves both hints down by 27.68 px after rounding.', delta: -27.68 },
  { area: 'workspace', state: 'add-menu', el: 'menu', part: 'text “New tab”', prop: 'only in app', cls: 'SPEC', why: OWNER },
  { area: 'workspace', state: 'add-menu', el: 'menu', part: 'text “Launch configurations”', prop: /^(content|y \(middle\))$/, cls: 'SPEC', why: OWNER + ' The original section uses the singular label.' },
  { area: 'workspace', state: 'empty', el: 'empty list', part: 'box', prop: /^(y|height)$/, cls: 'SPEC', why: OWNER + ' The original card keeps its Recent files, launch section and explanatory footer. They increase its height, so its top moves up while it stays centred.' },
  { area: 'workspace', state: 'empty', el: 'empty list', part: /^(text “(?:Open file…|Open URL…|New terminal|dev|preview)”|icon [1-4])$/, prop: /^(y|y \(middle\)|glyph)$/, cls: 'SPEC', why: OWNER + ' Original action order and Recent rows place the actions at different heights. The extractor’s first four matched glyphs include View changes and recent files in place of the prototype URL, terminal and launch glyphs.' },
  { area: 'workspace', state: 'empty', el: 'empty list', part: /^(text “(?:Open in the workspace|⌘J|⌘T|packages\/|zsh|Launch configuration|files, terminals)|icon (?:[5-9]|10) at|inner box [12] \(div\))/, prop: /^(missing in app|only in app)$/, cls: 'SPEC', why: OWNER + ' The original workspace keeps its recent files, action hints, separators and footer and does not insert the prototype title or shortcut hints.' },
  { area: 'transcript', state: 'workspace agent body', part: 'text “4m”', prop: 'missing in app', cls: 'SPEC', why: 'W8 specifies “running”, with the count when several. The live fixture returns one running task and the prototype writes its elapsed time instead.' },
  { area: 'transcript', state: 'workspace agent body', part: 'text “Running”', prop: 'only in app', cls: 'SPEC', why: 'W8 specifies “running” for the Agent header. The app also independently shows the nested Bash step as running.' },
  { area: 'transcript', state: 'workspace agent body', part: 'text “Stop”', prop: /^(x|y \(middle\)|color|size|weight)$/, cls: 'PROTO', why: 'The prototype assigns Stop the pdb class, which has no CSS rule. The app mounts the shared StopButton with its danger and focus styling.' },

  { area: 'transcript', state: /^(work collapsed|terminal states)$/, el: 'work header', part: /^icon 1 |^inner box 1 .*4×4/, prop: /missing in app|only in app/, cls: 'SPEC', why: 'T1b: “Claude’s history, interrupted Claude turns and killed sessions end neutral.” The fixture has no recorded outcome, so the app displays its neutral dot.' },
  { area: 'transcript', el: /^(tool row|agent row|.+ command|exploration row|exploration steps|delegated row [1-7])$/, part: /^text/, prop: 'x', cls: 'PROTO', why: 'The prototype gives its clipped screen-reader status span relative positioning in the flex row. Its 1 px width and 8 px gap displace the visible text by 9 px.', delta: 9 },
  { area: 'transcript', el: /^delegated row [1-3]$/, part: /^text “(?:waiting on you|running · 1m 04s|queued)”$/, prop: 'x', cls: 'SPEC', why: 'T1c: “Stop sits at the end of a live row, left of ‘Open in workspace’, in the same 24 px action.” The Stop action moves the receipt 24 px.', delta: 24 },
  { area: 'transcript', el: /^delegated row [1-3]$/, part: /^icon \d .*12×12/, prop: 'only in app', cls: 'SPEC', why: 'T1c: “The prototype draws no Stop in its transcript rows.” The app draws the live task’s Stop square.' },
  { area: 'transcript', el: 'tool body', state: 'write', part: 'box', prop: 'height', cls: 'DATA', why: 'The fixture contains fewer source lines and does not have the prototype sample’s truncation receipt.' },
  ...[
    ['work collapsed', 'Worked for 1m 12s', 'content', 'Worked for 1m 12s', 'Worked'],
    ['work collapsed', 'read 9 files, searched 4 times, edited 2 files, ', 'missing in app', 'shown', 'absent'],
    ['work collapsed', '1 failed, retried', 'missing in app', 'shown', 'absent'],
    ['work collapsed', 'edited 2 files, read 1 file, searched 2 patterns', 'only in app', 'absent', 'shown'],
    ['terminal states', 'Worked for 3s', 'content', 'Worked for 3s', 'Working'],
    ['terminal states', 'ran 1 command, 7 ways', 'content', 'ran 1 command, 7 ways', 'ran 4 commands'],
  ].map(([state, label, prop, proto, app]) => ({
    area: 'transcript', state, el: 'work header', part: `text “${label}”`, prop, proto, app,
    cls: 'DATA', why: 'The fixture supplies different tool counts, end evidence, and elapsed durations.',
  })),
  { area: 'transcript', state: 'terminal states', el: /^(running|passed|failed|stopped) command$/, part: /^text “(12s|exit|stopped ·)/, prop: /^(content|x|missing in app)$/, cls: 'DATA', why: 'The fixture supplies a status and short output without historical timing or a structured exit receipt.' },
  { area: 'transcript', state: 'terminal states', el: /^(passed|failed) command$/, part: /^icon 2 /, prop: 'only in app', cls: 'DATA', why: 'The fixture has output to disclose. The prototype’s status sample has no body.' },
  { area: 'transcript', state: 'cron-list', el: 'event marker', part: 'box', prop: /^(x|width)$/, cls: 'DATA', why: 'The pill is centred and the fixture’s shorter job count reduces its width.' },
  { area: 'transcript', state: 'cron-list', el: 'event marker', part: /^text “3 jobs”$|^icon 2$/, prop: /^(content|x)$/, cls: 'DATA', why: 'The fixture lists one job and the prototype shows three.' },
  { area: 'transcript', state: 'skill', el: 'event marker', part: /^text “412 lines”$/, prop: 'missing in app', cls: 'DATA', why: 'The synthetic skill result does not carry source-line metadata.' },
  { area: 'transcript', state: 'monitor', el: 'event marker', part: /^text “matched · 42s”$/, prop: 'missing in app', cls: 'DATA', why: 'The fixture provides a short monitor result without a match receipt or elapsed timing.' },
  { area: 'transcript', state: 'enter-worktree', el: 'event marker', part: /^text “feat\/quota-reset”$/, prop: 'content', cls: 'DATA', why: 'The fixture’s input names quota-reset and the prototype prints the full branch.' },

  // ── Shell ──────────────────────────────────────────────────────────────────
  { area: 'shell', el: 'title bar', part: /inner box [123] \(i\)/, prop: 'missing in app', cls: 'APP', why: 'The three window buttons are drawn by macOS, not by the page.' },
  { el: /usage capsule|title bar/, part: /\(span\) at \d+,\d+ 3×3/, prop: 'only in app', cls: 'SPEC', why: 'S1: "The shell matches today\'s app." The dots are the account cycle of the app\'s capsule; they sit in its right padding, so nothing else moves.' },
  { area: 'shell', el: 'sidebar', part: 'box', prop: /^(y|height|border top)$/, cls: 'SPEC', why: 'S2: the card\'s top hairline is the card\'s border in the app and the sidebar\'s in the prototype. The line paints in the same place, and every row inside has the prototype\'s position.' },

  // ── Session panel ──────────────────────────────────────────────────────────
  { el: 'Plan', prop: 'numerals', cls: 'SPEC', why: 'DESIGN.md, the Steady Number Rule: numbers that change in place use tabular figures.' },
  { el: 'diff header', prop: /numerals|width/, cls: 'SPEC', why: 'DESIGN.md, the Steady Number Rule: numbers that change in place use tabular figures.' },
  { area: 'panel', el: 'Activity', part: /24|3 failed/, prop: /content|^x$|missing|only/, state: /docked|needs/, cls: 'DATA', why: '"24+" in the prototype\'s text; the fixture has exactly 24 finished tasks, and "3 failed" stands to their left.' },
  ...[
    ['3 failed', 'x', '202.42', '217.55'],
    ['· 24+', 'content', '· 24+', '· 3'],
    ['· 24+', 'x', '252.38', '267.5'],
  ].map(([name, prop, proto, app]) => ({
    area: 'panel', state: 'earlier-open', el: 'Activity', part: `text “${name}”`, prop, proto, app,
    cls: 'DATA',
    why: 'Prototype lines 2328–2329 hardcode 24+ above three failed records. ActivitySection derives the count from the rendered records and reserves the plus for paginated history.',
  })),
  ...[
    ['codex.rs', 'y (middle)', 103.58, 159.58],
    ['edited', 'y (middle)', 103.8, 159.8],
    ['codex_tests.rs', 'y (middle)', 131.58, 187.58],
    ['edited', 'y (middle)', 131.8, 187.8],
    ['quota.md', 'y (middle)', 187.58, 103.58],
    ['mentioned', 'y (middle)', 187.8, 103.8],
    ['use-quota.ts', 'content', 'use-quota.ts', 'usage.ts'],
    ['use-quota.ts', 'y (middle)', 159.58, 131.58],
    ['edited', 'missing in app', 'shown', 'absent'],
    ['mentioned', 'only in app', 'absent', 'shown'],
  ].map(([name, prop, proto, app]) => ({
    area: 'panel', state: 'docked', el: 'Mentioned files', part: `text “${name}”`, prop, proto: String(proto), app: String(app),
    cls: 'DATA',
    why: 'Prototype line 2335 inserts the changed files between the second and third mentions. derive-session-items.ts appends modified-only files after all mentions. The six-row cutoff therefore includes usage.ts in the app and use-quota.ts in the prototype.',
  })),
  { area: 'panel', el: 'Launch', part: /icon/, prop: 'y', cls: 'PROTO', why: 'The prototype sets the play and stop glyphs on the text baseline (an inline svg), 1.7 px above the middle of the row; every other row icon is centred in it.' },

  { area: 'gates', state: /^(plan|question)$/, view: 'small', el: 'gate', part: 'box', prop: 'y', cls: 'SPEC', why: 'G1: “as ChatGateMount + GateCard do today” and “capped at 45 % of the height and scrolls inside.” The existing slot uses the chat container height. The prototype uses the window height, so its cap starts higher.' },

  // ── Composer ───────────────────────────────────────────────────────────────
  { area: 'composer', el: /^bottom strip$|^worktree, hovered$/, part: /“·”|feat\/quota-reset|“main”|icon 2 at|icon 3 at|^box$/, prop: /^(x|width|missing in app|only in app)$/, cls: 'SPEC', why: 'K8: the branch is a control of its own beside the place, with its glyph, and the app draws an independent separator between the two controls.' },
  { area: 'composer', state: /bottom/, el: 'bottom strip', part: /[+−]\d+/, prop: /^(content|x)$/, cls: 'DATA', why: 'The fixture\'s change counts.' },
  { area: 'composer', state: 'focus', el: 'card', prop: /^border/, cls: 'SPEC', why: 'C3: the focused card has the 2 px line and "no translucent halo".' },
  { area: 'composer', state: 'perm-menu', part: /inner box/, prop: /^(only in app|missing in app)$/, cls: 'PROTO', why: 'Opened from the keyboard, the prototype focuses the checked item and the app the first one that can be chosen (Radix). The focused row is drawn the same.' },
  { area: 'composer', state: 'model-menu', el: 'menu', part: /^text “(?:Use CLI setting|Use the model configured in Claude for this proj)”$/, prop: 'only in app', cls: 'SPEC', why: OWNER + ' The app keeps its CLI-default choice and its explanation.' },
  { area: 'composer', state: 'confirm-unattended', prop: 'focus outline', cls: 'SPEC', why: 'C13: "Cancel (focused)". The prototype focuses it without drawing the line.' },
  { area: 'composer', state: 'worktree-menu', el: 'menu', prop: /^(height|width|x|y|y \(middle\)|content|missing in app|only in app)$/, cls: 'SPEC', why: 'K8: no base branch ("from main") is known to the app, so the menu has no From row, the path is whole, in mono and in ink, and what is under it stands 20 px higher.' },
  { area: 'composer', state: 'files', part: /“log”|“diff”|inner box [26]/, prop: /color|fill/, cls: 'SPEC', why: 'C14: "its extension in a small tinted square (the app\'s per-extension colour)".' },
  { area: 'composer', state: 'captures', part: /“rs”|inner box 6/, prop: /color|fill/, cls: 'SPEC', why: 'C14: "its extension in a small tinted square (the app\'s per-extension colour)".' },
  { area: 'composer', state: /files|captures/, part: /icon \d at .* 32×32/, prop: 'missing in app', cls: 'DATA', why: 'The prototype draws its thumbnails as an svg; the fixture\'s are images.' },
  { area: 'composer', state: 'files', prop: 'content', cls: 'DATA', why: 'The fixture image\'s own size.' },
  { area: 'composer', state: 'quotes', prop: 'color', cls: 'SPEC', why: 'DESIGN.md: `faint` is never used for text. The source line is `meta`.' },

  // ── New session ────────────────────────────────────────────────────────────
  { area: 'new-session', el: /empty state|row, hovered/, part: /icon|“2m”/, prop: /^(glyph|colour|x|missing in app|only in app)$/, cls: 'DATA', why: 'Which of the three recent sessions runs is the session list\'s: the same spinner, "needs you" and time stand on other rows. A spinner is `live` (DESIGN.md, Live Blue).' },
  { area: 'new-session', state: 'project-menu', part: 'box', prop: 'height', delta: -34, cls: 'DATA', why: 'The fixture has a third project ("docs"), so the menu is one 34 px row taller.' },
  { area: 'new-session', state: 'branch-menu', part: /Search branches/, prop: 'color', cls: 'PROTO', why: 'prototype/index.html:1383 renders an unstyled browser placeholder. The prototype\'s placeholder is the browser\'s own grey, #757575; the app\'s is `meta`, as in every other field.' },
  { area: 'new-session', state: 'branch-menu', part: 'inner box 1', prop: /^(focus outline|border (?:top|right|bottom|left)|radius)$/, cls: 'SPEC', why: 'DESIGN.md, Inputs: "Fields … focus-line-inset". The focus line is on the 30 px search well, not on the row around it.' },
  { area: 'new-session', state: 'branch-menu', part: 'inner box 4 (div) at 4,212.67 292×50.19', prop: 'only in app', cls: 'PROTO', why: 'The field keeps focus in both (prototype/index.html:1383); the app\'s list also marks the option Enter would choose, the branch that is checked.' },
  { area: 'new-session', part: /icon/, prop: 'glyph', cls: 'SPEC', why: 'K7: the new-worktree glyph is the app\'s folder with a plus (0.85 units apart).' },
  { area: 'new-session', state: 'branch-menu', part: /^(box|text “Manage branches…”)$/, prop: /^(height|only in app)$/, cls: 'SPEC', why: 'K7: "Manage branches…" ends the menu, 59.2 px that the prototype\'s does not have.' },
  { area: 'new-session', state: 'no-project', el: 'draft strip', part: /^(box|text “Temporary”|icon \d+ at)/, prop: /^(height|width|only in app)$/, cls: 'SPEC', why: 'K7: the Temporary toggle shows with no project too.' },
  { area: 'new-session', state: 'no-project', el: 'empty state', prop: 'content', cls: 'PROTO', why: 'The project control is below the text, not above it.' },

  // ── Gates ──────────────────────────────────────────────────────────────────
  { area: 'gates', state: /^permission/, el: 'gate', prop: /^(height|x|y|y \(middle\)|content|missing in app|only in app)$/, cls: 'SPEC', why: 'G2: the gate lists what "Always allow" would save, and the button names the rule, so the card is 45.8 px taller and its buttons stand lower.' },
  { area: 'gates', state: 'reject-hover', prop: 'x', cls: 'SPEC', why: 'G2: the "Always allow" button before it names the rule, 41.3 px longer.' },
  { area: 'gates', state: /plan/, part: /inner box 9 \(button\)/, prop: 'only in app', cls: 'PROTO', why: 'The prototype\'s "Clear context" is the browser\'s own checkbox; the app\'s is its checkbox.' },
  { area: 'gates', state: /plan/, part: /What should be changed/, prop: 'color', cls: 'PROTO', why: 'The prototype\'s placeholder is the browser\'s own grey, #757575; the app\'s is `meta`, as in every other field.' },
  { area: 'gates', state: 'plan-keep', part: 'box', prop: 'y', cls: 'SPEC', why: 'G1: the slot is "capped at 45 % of the height and scrolls inside … as `ChatGateMount` + `GateCard` do today": 45 % of the conversation in the app, of the window in the prototype, so at 900 px the last 34 px of the card scroll.' },

  // ── Workspace ──────────────────────────────────────────────────────────────
  { area: 'workspace', el: 'workspace panel', part: 'box', prop: /^(x|y|width|height|border top|border left)$/, cls: 'SPEC', why: 'W4 and S2: the panel\'s left and top hairlines are the column\'s in the app; they paint in the same place.' },
  { area: 'workspace', state: /preview|tab-hover|panel-floating/, el: 'workspace tab 1', prop: /^(x|width|only in app)$/, cls: 'SPEC', why: 'W7: "Not changed by this prototype, keeping today\'s behaviour: … the per-tab Stop for launched processes". A running preview\'s tab has it, 30 px.' },
  { area: 'workspace', state: /preview|tab-hover/, el: /workspace tab [234]|tab, hovered/, part: /box|text|icon [23]|inner box 1/, prop: SHIFT, cls: 'SPEC', why: 'W7: the Stop of the first tab moves and narrows the ones after it.' },
  { area: 'workspace', state: /preview/, el: 'workspace tab 2', part: /icon/, prop: 'glyph', cls: 'DATA', why: 'A terminal needs a host, so a URL tab stands in for it; its place and size are the terminal tab\'s.' },
  { area: 'workspace', state: /preview/, el: 'address bar', prop: /^(x|width|content|only in app|missing in app)$/, cls: 'SPEC', why: 'C14 keeps Inspect and Region, and W7 keeps Run/Stop, the device switch and the capture tools, in the preview\'s bar; the prototype draws a stand-in with Back and Forward that the app\'s preview does not have.' },
  { area: 'workspace', state: 'code-files', el: 'file header', prop: /^(x|width|content|only in app|missing in app)$/, cls: 'SPEC', why: OWNER + ' The original viewer keeps its folder icon, breadcrumb segments and chevrons before the basename, plus the saved status and reveal buttons.' },
  { area: 'workspace', state: 'code-files', el: 'nested row', prop: 'glyph', cls: 'DATA', why: 'The prototype\'s second row is an open folder; the app\'s is closed until it is opened.' },
  { area: 'workspace', state: 'code', el: /code line/, prop: /^(color|content|only in app|missing in app)$/, cls: 'PROTO', why: 'The prototype colours keywords, strings and comments by hand; a grammar also colours functions, types and numbers, and splits the line into more parts.' },
  { area: 'workspace', state: 'code', el: 'line number', prop: /^(x|y|y \(middle\)|content)$/, cls: 'PROTO', why: 'One row later in the app (the gutter counts a hidden spacer row); its 16 px on the left is the comment gutter\'s.' },
  { area: 'workspace', state: 'diff', el: 'diff header', part: /icon/, prop: /^(x|glyph|only in app|missing in app)$/, cls: 'SPEC', why: 'W7: the previous, next and reveal buttons of the app\'s diff.' },

  // ── Menus, tooltips, dialogs, states ───────────────────────────────────────
  { area: 'overlays', state: /hover-(session|selected) row/, prop: /^(x|width|visible width|truncated|only in app)$/, cls: 'SPEC', why: 'DESIGN.md, session rows: hover adds Pin, Tags and Archive, and the title makes room for them.' },
  { area: 'overlays', state: /^focus-/, prop: 'focus outline', cls: 'SPEC', why: 'DESIGN.md, Focus: rows and tabs draw the line inside their edge (`focus-line-inset`), where a list would clip it; same 2 px, same colour.' },
  { area: 'overlays', state: 'filter-menu', part: 'box', prop: /^(x|y)$/, cls: 'SPEC', why: 'DESIGN.md: the group header\'s buttons are 24 px (22 px in the prototype), so the menu under them starts 1 px left and 1.4 px lower.' },
  { area: 'overlays', state: 'filter-menu', prop: /^(height|y|y \(middle\)|only in app)$/, cls: 'DATA', why: 'The fixture\'s sessions have tags, so the app\'s menu has a Tags group.' },
  { area: 'overlays', state: /^tooltip/, part: 'box', prop: 'x', cls: 'PROTO', why: 'Half a pixel: both are centred on the control, the prototype\'s rounded the other way.' },
  { area: 'overlays', state: 'sheet', el: 'scrim', prop: 'fill', cls: 'PROTO', why: 'The prototype\'s scrim stands over its own page ground (#d6d6da); the scrim is the same colour.' },
  { area: 'overlays', state: 'sheet', prop: /^(height|y|y \(middle\)|content|only in app|missing in app)$/, cls: 'SPEC', why: 'H1: the sheet "follows the app\'s registry": its labels, its order within Chat, and no "Open automations", so it is one row shorter.' },
  { area: 'overlays', state: 'scrollbar', prop: 'fill', cls: 'PROTO', why: 'Ink at 26 % on both sides; the prototype\'s thumb is drawn outside the panel, over its page ground.' },
  { area: 'overlays', state: 'scrollbar', prop: /^(x|y|width|height)$/, cls: 'SPEC', why: 'S3: "2 px from the edge". The panel\'s edge is its hairline in the app and the hairline\'s outside in the prototype.' },
];

const hit = (want, have) => want === undefined || (want instanceof RegExp ? want.test(have) : want === have);
const FIELDS = ['area', 'state', 'view', 'theme', 'el', 'part', 'prop', 'proto', 'app'];
export function classify(row) {
  const i = RULES.findIndex((rule) => FIELDS.every((f) => hit(rule[f], row[f])) && (rule.delta === undefined || Math.abs(Number(row.proto) - Number(row.app) - rule.delta) < 0.01));
  return i < 0 ? { cls: 'OPEN', why: '', rule: -1 } : { cls: RULES[i].cls, why: RULES[i].why, rule: i };
}
