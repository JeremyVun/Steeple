// One sentence for each failure a person can meet anywhere on the site (design §17.28, Q7).

export const TOO_MANY = 'Too many attempts. Try again in a minute.';
export const UNREACHED = 'Couldn’t reach Steeple. Check your connection and try again.';
export const SLOW = 'Steeple took too long to respond. Try again in a moment.';
export const NOT_CHECKED = 'Couldn’t confirm you’re a person. Wait a moment and try again.';

/** The sentence for a failure that reads the same wherever it happens, or `otherwise`. */
export function trouble(error, otherwise) {
  return error?.status === 429 ? TOO_MANY
    : error?.timedOut ? SLOW
      : error?.status === 0 ? UNREACHED
        : error?.code === 'turnstile_failed' ? NOT_CHECKED
          : otherwise;
}
