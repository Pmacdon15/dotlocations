"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";

/** Only rendered when Clerk keys are set. Sign-in is optional: it just keeps your stats. */
export function AuthControls() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <span className="inline-block h-7 w-16" aria-hidden />;
  return isSignedIn ? (
    <UserButton />
  ) : (
    <SignInButton mode="modal">
      <button type="button" className="rounded bg-white/10 px-3 py-1 hover:bg-white/20">
        Sign in
      </button>
    </SignInButton>
  );
}
