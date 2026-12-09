import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

export default authEnabled ? clerkMiddleware() : () => NextResponse.next();

export const config = {
  matcher: [
    // Skip Next internals, static files and Workflow's internal routes.
    "/((?!_next|\\.well-known/workflow/|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|kml|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
