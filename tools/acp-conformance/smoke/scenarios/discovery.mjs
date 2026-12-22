import { check, expectEqual, expectError, expectResult } from '../expect.mjs';

function selectValues(option) {
  return (option.options ?? []).flatMap((entry) => (Array.isArray(entry.options) ? entry.options : [entry]));
}

function checkCommands(commands) {
  check(Array.isArray(commands) && commands.length > 0, 'Mainframe advertises its slash commands in session/new');
  const names = commands.filter((c) => c.type === 'command').map((c) => c.name);
  check(
    names.every((name) => /^\S+$/.test(name)),
    'Command names contain no whitespace',
  );
  expectEqual(new Set(names).size, names.length, 'Command names are unique within the list');
}

function checkConfig(options) {
  check(Array.isArray(options) && options.length > 0, 'Mainframe advertises its config options in session/new');
  const ids = options.map((o) => o.configId);
  expectEqual(new Set(ids).size, ids.length, 'configId values are unique');
  check(
    options.some((o) => o.category === 'model'),
    'A model selector is advertised with category model',
  );
  for (const option of options.filter((o) => o.type === 'select')) {
    const values = selectValues(option).map((v) => v.value);
    check(values.includes(option.currentValue), `currentValue of ${option.configId} is one of its values`);
  }
}

async function setOption(peer, sessionId, options) {
  const target = options.find((o) => o.type === 'select' && selectValues(o).length > 1);
  check(target, 'At least one select option offers more than one value to switch between');
  const next = selectValues(target).find((v) => v.value !== target.currentValue).value;
  const params = { sessionId, configId: target.configId, type: 'id', value: next };
  const updated = expectResult(await peer.call('session/set_config_option', params), 'set_config_option succeeds');
  const ids = updated.configOptions.map((o) => o.configId);
  check(
    options.every((o) => ids.includes(o.configId)),
    'The response carries the complete option list',
  );
  const changed = updated.configOptions.find((o) => o.configId === target.configId);
  check(
    selectValues(changed).some((v) => v.value === changed.currentValue),
    'The new value is a listed value',
  );
  const unknown = { sessionId, configId: 'acp_conformance_unknown', type: 'id', value: next };
  expectError(await peer.call('session/set_config_option', unknown), -32602, 'An unknown configId is -32602');
  const mismatched = { ...params, type: 'boolean', value: true };
  expectError(await peer.call('session/set_config_option', mismatched), -32602, 'A mismatched value type is -32602');
  return updated.configOptions;
}

async function commandsAndConfig(ctx) {
  const { peer } = await ctx.connect('discovery');
  const created = await ctx.newSession(peer);
  checkCommands(created.availableCommands);
  checkConfig(created.configOptions);
  const current = await setOption(peer, created.sessionId, created.configOptions);
  const { peer: other } = await ctx.connect('discovery-resume');
  const resumed = expectResult(
    await other.call('session/resume', { sessionId: created.sessionId, cwd: ctx.target.cwd, mcpServers: [] }),
    'session/resume succeeds',
  );
  const names = (list) => (list ?? []).map((c) => c.name).sort();
  expectEqual(names(resumed.availableCommands), names(created.availableCommands), 'Resume returns the command list');
  const values = (list) => (list ?? []).map((o) => [o.configId, o.currentValue]).sort();
  expectEqual(values(resumed.configOptions), values(current), 'Resume returns the current config values');
}

export default [{ id: 'session.commands-config', spec: 'session-config-options', run: commandsAndConfig }];
