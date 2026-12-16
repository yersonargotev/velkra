/**
 * The Opening State: what the Store starts using Velkra with, recorded and
 * confirmed once by the Administrator. It needs no Stock counted, and it
 * orchestrates the other domains once (see opening-state).
 */
export {
  confirmOpeningState,
  type ConfirmOpeningStateError,
  listOpeningStates,
  OPENING_STATE_CONFIRMED,
  type OpeningLayawayInput,
  type OpeningLayawayLineInput,
  type OpeningLayawayProblem,
  type OpeningState,
  openingState,
  type OpeningStateInput,
} from "./opening-state";
