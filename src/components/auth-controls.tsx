"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";

/** Only rendered when Clerk keys are set. Sign-in is optional: it keeps your stats and alert devices. */
export function AuthControls() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <span className="inline-block h-7 w-16" aria-hidden />;
  return isSignedIn ? (
    <span className="inline-flex items-center gap-3">
      <Link href="/profile" className="text-slate-200 underline-offset-4 hover:text-white hover:underline">
        Profile
      </Link>
      <UserButton />
    </span>
  ) : (
    <SignInButton mode="modal">
      <button type="button" className="rounded bg-white/10 px-3 py-1 hover:bg-white/20">
        Sign in
      </button>
    </SignInButton>
  );
}
