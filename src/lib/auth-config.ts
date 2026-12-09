/**
 * Sign-in is optional: reporting works fully without it. Until Clerk keys are
 * added in Vercel, the app runs with sign-in switched off.
 */
export const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
