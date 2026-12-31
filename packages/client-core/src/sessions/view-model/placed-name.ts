/** A bot's name outside a list grouped by project, since most projects have a bot called Coordinator. */
export const placedName = (name: string, project?: string) => (project ? `${project} / ${name}` : name);

/** What a coordinator is, for a place that shows its name too. Empty when the name is the same word. */
export const coordinatorRole = (name: string) => (name.toLowerCase() === 'coordinator' ? '' : 'Coordinator');
