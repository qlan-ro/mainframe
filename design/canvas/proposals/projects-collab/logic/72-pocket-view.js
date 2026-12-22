function pocketView(s, who, b) {
  if (!s.people[who].pocket.open) return { desktop: true };
  const { phone, workers, groups, current } = phoneState(s, who);
  const host = current?.host;
  const available = !!host?.connected;
  const draft = phone.drafts[phone.key] || '';
  const blockedFile = current?.shared && !!phone.files?.[phone.key];
  const pickWorkers = phone.key === 'workers';
  const subtitle = host ? current.project + ' · ' + host.name : '';
  return {
    open: true, desktop: false, list: !current && !pickWorkers, pickWorkers, chat: !!current,
    title: current?.label || (pickWorkers ? 'Workers' : 'Pocket'), subtitle,
    count: workers.filter(w => w.connected).length + ' connected',
    back: b.on('phoneOpen', { key: pickWorkers ? phone.previous : '' }), manage: b.on('phoneOpen', { key: 'workers' }),
    workers: workers.map(w => ({ ...w, toggle: b.on('phoneConnect', { id: w.id }), action: w.enabled ? 'Disconnect' : 'Connect' })),
    groups: groups.map(group => ({ title: group.title, rows: group.rows.map(r => ({
      label: r.label, meta: [r.host?.name || 'Unavailable', r.readOnly ? 'Read only' : r.shared ? 'Shared' : ''].filter(Boolean).join(' · '),
      badge: r.host?.connected ? '' : r.host?.state || 'Unavailable', open: b.on('phoneOpen', { key: r.key }),
    })) })),
    unavailable: !!current && !available, available,
    reason: !host ? 'Worker unavailable.' : host.state === 'Offline' ? host.name + ' is offline. Reconnect it to resume this conversation.'
      : 'Connect to ' + host.name + ' to resume this conversation.',
    messages: available ? current.messages.map(m => msgView(m, b, true, current.agent || current.label)) : [],
    busy: !!current?.busy, writable: available && !current.readOnly, readOnly: available && current.readOnly,
    audience: blockedFile ? 'Remove the private file before sending to a shared bot.' : 'Shared with the project',
    shared: available && current.shared && !current.readOnly, draft: available ? draft : '', input: b.val('phoneInput'),
    key: b.key('phoneSend'), send: b.on('phoneSend'), cant: !draft.trim() || !!current?.busy || !!blockedFile,
    placeholder: 'Message ' + (current?.agent || current?.label || ''), off: !available,
  };
}
