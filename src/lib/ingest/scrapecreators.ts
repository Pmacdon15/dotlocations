export type GroupPost = {
  id: string;
  text: string | null;
  /** Unix seconds. */
  publishTime: number | null;
  permalink: string | null;
};

type ApiPost = {
  id?: string | number;
  text?: string | null;
  publishTime?: number | null;
  permalink?: string | null;
  url?: string | null;
};

type ApiResponse = { success?: boolean; posts?: ApiPost[]; cursor?: string | null };

const ENDPOINT = "https://api.scrapecreators.com/v1/facebook/group/posts";

/** One page (~3 posts, 1 credit) of a public group's newest posts. */
export async function fetchGroupPage(
  groupUrl: string,
  cursor?: string | null,
): Promise<{ posts: GroupPost[]; cursor: string | null }> {
  const apiKey = process.env.SCRAPECREATORS_API_KEY;
  if (!apiKey) throw new Error("SCRAPECREATORS_API_KEY is not set");

  const params = new URLSearchParams({ url: groupUrl, sort_by: "CHRONOLOGICAL" });
  if (cursor) params.set("cursor", cursor);

  const res = await fetch(`${ENDPOINT}?${params}`, { headers: { "x-api-key": apiKey } });
  if (!res.ok) throw new Error(`ScrapeCreators ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as ApiResponse;

  return {
    posts: (body.posts ?? [])
      .filter((p) => p.id != null)
      .map((p) => ({
        id: String(p.id),
        text: p.text ?? null,
        publishTime: typeof p.publishTime === "number" ? p.publishTime : null,
        permalink: p.permalink ?? p.url ?? null,
      })),
    cursor: body.cursor ?? null,
  };
}
