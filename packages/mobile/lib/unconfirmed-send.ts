/** A send whose prompt went out with no answer: it may be in the conversation already. */
export class UnconfirmedSend extends Error {
  constructor() {
    super('Delivery could not be confirmed. Check the conversation before sending again.');
    this.name = 'UnconfirmedSend';
  }
}
