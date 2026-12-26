/** The sidebar row of a session, to ask beside it. Undefined while the row is not on screen. */
export const rowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-slot=sidebar] [data-chat-id=${JSON.stringify(id)}]`) ?? undefined;
