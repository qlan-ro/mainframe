/** Keeps the menu open and gives the pressed row, so a question can stand beside it. */
export function askBeside(event: Event): HTMLElement {
  event.preventDefault();
  return event.target as HTMLElement;
}
