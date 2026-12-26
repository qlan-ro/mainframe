/** The app's one way to write a time of day: the reader's own clock, 12 or 24 hours. */
export const formatClock = (at: Date | number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
