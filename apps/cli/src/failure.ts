/** Why a command stops: its message for the person, and its exit code. */
export class Failure extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

/** The usage was wrong: a missing profile, an unknown command. */
export const USAGE_EXIT = 2;
