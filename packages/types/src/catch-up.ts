/** Where a session stands, for a person who comes back to it. A point nothing is known about is absent. */
export interface CatchUp {
  done?: string;
  open?: string;
  /** What the person decided. */
  decided?: string;
}
