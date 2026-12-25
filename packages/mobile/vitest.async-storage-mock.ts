/** Remembers nothing. A test of what survives a restart mocks the module with a store of its own. */
export default {
  getItem: async (_key: string): Promise<string | null> => null,
  setItem: async (_key: string, _value: string) => {},
  removeItem: async (_key: string) => {},
};
