/** The first line worth reading of what Git or a launch printed. */
export function plainReason(output: string, launch = false) {
  if (launch) {
    const command = /(?:spawn (\S+) ENOENT|(?:^|: )([\w.-]+): (?:command )?not found)/m.exec(output);
    if (command) return `The command ${command[1] ?? command[2]} wasn’t found.`;
    if (/EADDRINUSE/.test(output)) return 'The port is already in use.';
  } else {
    if (/non-fast-forward|fetch first|remote contains work/i.test(output)) return 'The remote has newer commits.';
    if (/protected branch/i.test(output)) return 'The remote branch is protected.';
    if (/authentication failed|permission denied \(publickey\)/i.test(output))
      return 'Git couldn’t sign in to the remote.';
    if (/could not resolve host/i.test(output)) return 'Git couldn’t reach the remote.';
  }
  const reason = output.replace(/^Command failed: git [^\n]*\n/, '').replace(/^fatal: /, '');
  return reason.trim().split(/\r?\n/, 1)[0];
}

function gitTitle(output: string, push: boolean) {
  const operation = /^Command failed: git (push|pull|fetch|rebase|merge)\b/.exec(output)?.[1];
  if (push || operation === 'push') {
    const branch = /\[rejected\]\s+(\S+)\s+->/.exec(output)?.[1];
    return branch ? `Couldn’t push ${branch}` : 'Couldn’t push';
  }
  return operation ? `Couldn’t ${operation}` : 'Git operation failed';
}

export function toastFailure(title: string, description?: string) {
  const launch = /^Failed to (start|restart) "(.+?)": ([\s\S]+)/.exec(title);
  const push = /^Push rejected: ([\s\S]+)/.exec(title);
  const git = title.startsWith('Command failed: git ');
  const output = launch?.[3] ?? push?.[1] ?? (git ? title : description);
  if (!output) return;
  const isLaunch = !!launch || /^Couldn’t (?:re)?start /.test(title);
  if (launch) title = `Couldn’t ${launch[1]} ${launch[2]}`;
  else if (git || push) title = gitTitle(output, !!push);
  else if (!isLaunch && !/^(?:Git operation failed|Push failed|Couldn’t (?:push|pull|fetch)\b)/.test(title)) return;
  return { title, description: plainReason(output, isLaunch), details: output };
}
