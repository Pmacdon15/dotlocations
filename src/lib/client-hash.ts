import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";

/**
 * A one-way hash of the reporter's IP, used only for rate limiting. The raw IP
 * is never stored, and the hash is never shown to anyone.
 */
export async function clientHash(): Promise<string> {
  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  const salt = process.env.RATE_LIMIT_SALT ?? process.env.CRON_SECRET ?? "dotlocations";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}
