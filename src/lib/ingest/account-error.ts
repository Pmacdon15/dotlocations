/**
 * ScrapeCreators answers that no retry can fix. 401 and 402 are about the
 * whole account (a bad key, or no credits left), so every other source in the
 * same poll would fail the same way. A 403 can be one endpoint's, so the poll
 * goes on to the next source.
 */
export const ACCOUNT_ERROR_REASONS: Record<number, string> = {
  401: "API key rejected",
  402: "out of credits",
  403: "access denied",
};
const ACCOUNT_WIDE_STATUSES = new Set([401, 402]);

/** Starts every account error's message, so the poll can tell one apart after a step fails. */
export const ACCOUNT_ERROR_PREFIX = "ScrapeCreators";

/**
 * A ScrapeCreators error that retrying won't fix. `fatal` makes the workflow
 * fail the step on the first attempt instead of retrying it (see
 * `FatalError.is` in the `workflow` package), without importing the workflow
 * runtime here.
 */
export class ScrapeCreatorsAccountError extends Error {
  readonly fatal = true;
  readonly status: number;

  constructor(status: number) {
    super(accountErrorMessage(status));
    this.name = "ScrapeCreatorsAccountError";
    this.status = status;
  }
}

/** The stable error message (and Sentry title) for an account error status. */
export function accountErrorMessage(status: number): string {
  return `${ACCOUNT_ERROR_PREFIX} ${ACCOUNT_ERROR_REASONS[status] ?? "account error"} (${status})`;
}

export function isAccountErrorStatus(status: number): boolean {
  return status in ACCOUNT_ERROR_REASONS;
}

/**
 * True when `err` (as it reaches the workflow after a step failed, so possibly
 * rebuilt from its message) means every source would fail: stop the poll.
 */
export function isAccountWideError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return [...ACCOUNT_WIDE_STATUSES].some((status) => message.includes(accountErrorMessage(status)));
}
