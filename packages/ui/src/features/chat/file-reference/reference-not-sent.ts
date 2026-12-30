import { NotSentError } from '@qlan-ro/mainframe-client-core';

/** A referenced file held back before it left this Mac, with the reason in the person's words. */
export class ReferenceNotSent extends NotSentError {
  override name = 'ReferenceNotSent';
}
