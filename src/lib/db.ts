import "server-only";
import { type NeonQueryFunction, neon } from "@neondatabase/serverless";

let client: NeonQueryFunction<false, false> | undefined;

export function sql() {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    client = neon(url);
  }
  return client;
}
