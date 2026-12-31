/** A bot's name outside a list grouped by project, since every project can have an Atlas. */
export const placedName = (name: string, project?: string) => (project ? `${project} / ${name}` : name);
