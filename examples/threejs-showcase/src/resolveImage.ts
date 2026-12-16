/**
 * resolveImage: turn a search phrase ("a red road bicycle") into an image URL, for Photo.
 *
 * It asks the Wikimedia Commons API for the first file matching the phrase and takes an
 * 800-px-wide thumbnail. Commons images are freely licensed, and the API allows browser calls
 * (`origin=*`). Results are cached in localStorage by phrase, so a replay doesn't search again.
 */
const CACHE_PREFIX = "oui3-image:";

export async function resolveImage(phrase: string): Promise<string> {
  const key = CACHE_PREFIX + phrase.trim().toLowerCase();
  const cached = safeGet(key);
  if (cached) return cached;

  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: phrase,
    gsrnamespace: "6", // the File: namespace
    gsrlimit: "1",
    prop: "imageinfo",
    iiprop: "url",
    iiurlwidth: "800",
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`);
  if (!res.ok) throw new Error(`image search failed: ${res.status}`);
  const data = (await res.json()) as {
    query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string }[] }> };
  };
  const page = Object.values(data.query?.pages ?? {})[0];
  const url = page?.imageinfo?.[0]?.thumburl ?? page?.imageinfo?.[0]?.url;
  if (!url) throw new Error(`no image for "${phrase}"`);
  safeSet(key, url);
  return url;
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or full storage: just don't cache.
  }
}
