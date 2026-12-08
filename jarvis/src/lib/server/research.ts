// Web research for the voice agent: search the web and read pages.
// Called by ElevenLabs webhook tools through /api/tools/*.

import { safeEqual } from "@/lib/server/auth";

export const TOOL_SECRET_HEADER = "x-jarvis-tool-secret";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const TIMEOUT_MS = 9000;
const MAX_PAGE_CHARS = 6000;

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchResponse {
  query: string;
  source: string;
  answer?: string;
  results: SearchResult[];
}

/** Webhook calls carry a shared secret, checked in constant time. */
export function isToolRequestAllowed(headerValue: string | null): boolean {
  const secret = process.env.JARVIS_TOOL_SECRET;
  if (!secret || !headerValue) return false;
  return safeEqual(headerValue, secret);
}

async function get(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { "User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.7", ...init?.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

// Matches a tag even when an attribute value contains ">".
const TAG = /<(?:[^>"']|"[^"]*"|'[^']*')*>/g;

function stripTags(html: string): string {
  return decodeEntities(html.replace(TAG, " ")).replace(/\s+/g, " ").trim();
}

// --- Search backends -------------------------------------------------------

/** Tavily (best quality, made for AI agents). Used when TAVILY_API_KEY is set. */
async function searchTavily(query: string, deep: boolean): Promise<SearchResponse | null> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return null;
  const res = await get("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      query,
      search_depth: deep ? "advanced" : "basic",
      include_answer: true,
      max_results: deep ? 8 : 5,
    }),
  });
  if (!res.ok) throw new Error(`tavily ${res.status}`);
  const data = (await res.json()) as {
    answer?: string;
    results?: { title: string; url: string; content: string }[];
  };
  return {
    query,
    source: "tavily",
    answer: data.answer || undefined,
    results: (data.results ?? []).map((r) => ({
      title: r.title,
      url: r.url,
      snippet: r.content.slice(0, deep ? 900 : 500),
    })),
  };
}

/** Bing web results (no key needed). */
async function searchBing(query: string, deep: boolean): Promise<SearchResult[]> {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=fr&count=${deep ? 15 : 10}`;
  const res = await get(url);
  if (!res.ok) throw new Error(`bing ${res.status}`);
  const html = await res.text();
  const results: SearchResult[] = [];
  for (const chunk of html.split(/<li class="b_algo"/).slice(1)) {
    const a = /<h2[^>]*>\s*<a[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(chunk);
    if (!a) continue;
    const link = resolveBingLink(decodeEntities(a[1]));
    if (!link || !/^https?:\/\//.test(link)) continue;
    const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(chunk.slice(a.index + a[0].length));
    results.push({ title: stripTags(a[2]), url: link, snippet: p ? stripTags(p[1]) : "" });
    if (results.length >= (deep ? 10 : 6)) break;
  }
  return results;
}

/** Bing wraps links as bing.com/ck/a?...&u=a1<base64url>. */
function resolveBingLink(href: string): string | null {
  try {
    const u = new URL(href, "https://www.bing.com");
    if (u.hostname.endsWith("bing.com") && u.pathname.startsWith("/ck/")) {
      const enc = u.searchParams.get("u");
      if (!enc?.startsWith("a1")) return null;
      const b64 = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      return Buffer.from(b64, "base64").toString("utf8");
    }
    return u.toString();
  } catch {
    return null;
  }
}

/** Latest news headlines from Google News (RSS, no key needed). */
async function searchNews(query: string, max: number): Promise<SearchResult[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=fr&gl=SN&ceid=SN:fr`;
  const res = await get(url);
  if (!res.ok) throw new Error(`news ${res.status}`);
  const xml = await res.text();
  const items: SearchResult[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const field = (tag: string) =>
      stripTags((new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(m[1])?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, ""));
    const date = field("pubDate");
    const when = date ? new Date(date) : null;
    items.push({
      title: field("title"),
      url: field("link"),
      snippet: `Actualité — ${field("source") || "presse"}${when && !Number.isNaN(+when) ? `, publié le ${when.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dakar" })}` : ""}`,
    });
    if (items.length >= max) break;
  }
  return items;
}

/** Bing web results plus the latest news, fetched in parallel. */
async function searchFree(query: string, deep: boolean): Promise<SearchResponse | null> {
  const [web, news] = await Promise.allSettled([searchBing(query, deep), searchNews(query, deep ? 6 : 4)]);
  if (web.status === "rejected") console.error("[research] bing:", String(web.reason));
  if (news.status === "rejected") console.error("[research] news:", String(news.reason));
  const webResults = web.status === "fulfilled" ? web.value : [];
  const newsResults = news.status === "fulfilled" ? news.value : [];
  if (!webResults.length && !newsResults.length) return null;
  return {
    query,
    source: [webResults.length && "bing", newsResults.length && "google-news"].filter(Boolean).join("+"),
    results: [...webResults, ...newsResults],
  };
}

/** Wikipedia (French), always available as a last resort. */
async function searchWikipedia(query: string): Promise<SearchResponse | null> {
  const url = `https://fr.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=5&srsearch=${encodeURIComponent(query)}`;
  const res = await get(url);
  if (!res.ok) throw new Error(`wiki ${res.status}`);
  const data = (await res.json()) as { query?: { search?: { title: string; snippet: string }[] } };
  const results = (data.query?.search ?? []).map((r) => ({
    title: r.title,
    url: `https://fr.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    snippet: stripTags(r.snippet),
  }));
  return results.length ? { query, source: "wikipedia", results } : null;
}

export async function webSearch(query: string, deep = false): Promise<SearchResponse> {
  const backends = [() => searchTavily(query, deep), () => searchFree(query, deep), () => searchWikipedia(query)];
  for (const run of backends) {
    try {
      const r = await run();
      if (r) return r;
    } catch (e) {
      console.error("[research] search backend failed:", e instanceof Error ? e.message : e);
    }
  }
  return { query, source: "none", results: [] };
}

// --- Page reading ----------------------------------------------------------

/** Refuses local and private-network targets. */
export function isPublicHttpUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".internal") ||
    h.endsWith(".local") ||
    !h.includes(".") && !h.includes(":") ||
    /^(127|10|0)\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
    h.includes(":") // IPv6 literals
  ) {
    return null;
  }
  return u;
}

function extractMainText(html: string): { title: string; text: string } {
  const title = stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");
  let body = html
    .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const main = /<(article|main)[^>]*>([\s\S]*?)<\/\1>/i.exec(body);
  if (main && main[2].length > 800) body = main[2];
  const text = decodeEntities(
    body
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, "\n")
      .replace(TAG, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return { title, text };
}

export async function readPage(
  raw: string,
): Promise<{ url: string; title: string; content: string; truncated: boolean } | { error: string }> {
  const u = isPublicHttpUrl(raw);
  if (!u) return { error: "Adresse invalide ou non autorisée." };
  let res: Response;
  try {
    res = await get(u.toString(), { redirect: "follow" });
  } catch {
    return { error: "La page n'a pas répondu à temps." };
  }
  if (!res.ok) return { error: `La page a répondu avec l'erreur ${res.status}.` };
  // Redirects must not land on a private address either.
  if (res.url && !isPublicHttpUrl(res.url)) return { error: "Redirection refusée." };
  const type = res.headers.get("content-type") ?? "";
  if (!/text\/html|text\/plain|application\/xhtml/.test(type)) {
    return { error: "Ce type de document ne peut pas être lu (pas une page web)." };
  }
  const html = (await res.text()).slice(0, 1_500_000);
  const { title, text } = type.includes("text/plain") ? { title: "", text: html } : extractMainText(html);
  return {
    url: res.url || u.toString(),
    title,
    content: text.slice(0, MAX_PAGE_CHARS),
    truncated: text.length > MAX_PAGE_CHARS,
  };
}
