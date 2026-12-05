import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

/**
 * Song search for the built-in player. Uses the free iTunes Search API, which returns
 * 30-second previews with cover art. Full songs open in Spotify or YouTube Music.
 */
type ItunesTrack = { trackId: number; trackName: string; artistName: string; artworkUrl100?: string; previewUrl?: string; trackViewUrl?: string };

export async function GET(req: Request) {
  const blocked = limit(req, "music", 30);
  if (blocked) return blocked;
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 100);
  if (!q) return NextResponse.json({ tracks: [] });
  try {
    const r = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=12&country=IN&term=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { results: ItunesTrack[] };
    const tracks = j.results
      .filter((t) => t.previewUrl?.startsWith("https://"))
      .slice(0, 8)
      .map((t) => ({
        id: String(t.trackId),
        title: t.trackName,
        artist: t.artistName,
        art: t.artworkUrl100?.replace("100x100bb", "300x300bb"),
        src: t.previewUrl!,
      }));
    return NextResponse.json({ tracks });
  } catch {
    return NextResponse.json({ tracks: [], error: "Music search didn't answer" }, { status: 502 });
  }
}
