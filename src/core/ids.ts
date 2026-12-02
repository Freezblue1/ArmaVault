import { v7 as uuidv7 } from 'uuid';

/** Produces a new record id. */
export type IdGen = () => string;
/** Produces the current time as an ISO-8601 UTC string with milliseconds. */
export type Clock = () => string;

export const defaultIdGen: IdGen = () => uuidv7();
export const defaultClock: Clock = () => new Date().toISOString();
