import "server-only";
import { sql } from "@/lib/db";
import { ACTIVE_FOR_MS } from "@/lib/lifecycle";
import { getUserPushSubscriptions } from "@/lib/push";

export type UserStats = { reports: number; daysActive: number; lastReportAt: string | null };

export async function getUserStats(userId: string): Promise<UserStats> {
  const [row] = (await sql()`
    select count(*)::int as reports,
           count(distinct date_trunc('day', created_at at time zone 'America/Edmonton'))::int as days,
           max(created_at) as last
    from reports where user_id = ${userId}
  `) as { reports: number; days: number; last: string | Date | null }[];
  return {
    reports: row?.reports ?? 0,
    daysActive: row?.days ?? 0,
    lastReportAt: row?.last ? new Date(row.last).toISOString() : null,
  };
}

/**
 * Placeholder "current status" until the profile shape is decided: a level
 * from report count, plus "on the road" if they reported in the last 4 hours.
 */
export function contributorStatus(stats: UserStats, now: number): string {
  const level =
    stats.reports >= 50 ? "Road Captain" : stats.reports >= 15 ? "Regular" : stats.reports >= 1 ? "Spotter" : "New";
  const recent = stats.lastReportAt && now - new Date(stats.lastReportAt).getTime() < ACTIVE_FOR_MS;
  return recent ? `${level} · on the road` : level;
}

export async function getProfile(userId: string) {
  const [stats, pushDevices] = await Promise.all([
    getUserStats(userId),
    getUserPushSubscriptions(userId).catch(() => []),
  ]);
  return { stats, status: contributorStatus(stats, Date.now()), pushDevices };
}
