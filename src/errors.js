export class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

export function invariant(condition, message) {
  if (!condition) throw new UserError(message);
}

export const isUnknownChannel = (error) => error?.code === 10003;
