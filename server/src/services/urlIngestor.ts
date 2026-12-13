import dns from "dns/promises";
import net from "net";
import * as cheerio from "cheerio";

const MAX_FETCH_BYTES = 5 * 1024 * 1024; // 5 MB
const FETCH_TIMEOUT_MS = 15_000;

export interface IngestedUrlContent {
  sourceFile: string;
  sourceUrl: string;
  text: string;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80") ||
      lower.startsWith("::ffff:127.") ||
      lower.startsWith("::ffff:10.") ||
      lower.startsWith("::ffff:192.168.") ||
      lower.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }
  return false;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    throw new Error("Local/private network URLs are not allowed.");
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("Private IP addresses are not allowed.");
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) {
    throw new Error(`Could not resolve hostname "${host}".`);
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error("URL resolves to a restricted private IP address.");
    }
  }

  return parsed;
}

async function readResponseWithLimit(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) {
    return res.text();
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_FETCH_BYTES) {
        await reader.cancel();
        throw new Error("Remote page exceeds the 5 MB download limit.");
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

function sanitizeSourceName(title: string, url: URL): string {
  const base = title
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70);

  const fallback = `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`
    .replace(/[\\/:*?"<>|]+/g, "-")
    .slice(0, 70);

  return `${base || fallback} [${url.hostname}]`;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function extractYouTubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be") {
    return url.pathname.slice(1).split("/")[0] || null;
  }
  if (host.endsWith("youtube.com")) {
    const v = url.searchParams.get("v");
    if (v) return v;
    const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/);
    if (match) return match[1];
  }
  return null;
}

async function tryExtractYouTubeContent(
  url: URL,
  html: string
): Promise<IngestedUrlContent | null> {
  const videoId = extractYouTubeVideoId(url);
  if (!videoId) return null;

  const $ = cheerio.load(html);
  const title =
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("title").text().replace(/\s*-\s*YouTube$/i, "").trim() ||
    `YouTube Video ${videoId}`;

  const description =
    $('meta[property="og:description"]').attr("content")?.trim() || "";

  // Look for embedded captionTracks JSON inside ytInitialPlayerResponse
  const captionMatch = html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
  let transcriptText = "";

  if (captionMatch) {
    try {
      const tracks = JSON.parse(captionMatch[1]) as Array<{
        baseUrl?: string;
        languageCode?: string;
      }>;
      const preferred =
        tracks.find((t) => t.languageCode?.startsWith("en")) ?? tracks[0];

      if (preferred?.baseUrl) {
        const capUrl = await assertSafePublicUrl(preferred.baseUrl);
        const capRes = await fetch(capUrl.toString(), {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (capRes.ok) {
          const xml = await readResponseWithLimit(capRes);
          const $xml = cheerio.load(xml, { xmlMode: true });
          const lines: string[] = [];
          $xml("text").each((_i, el) => {
            const line = decodeXmlEntities($xml(el).text()).replace(/\s+/g, " ").trim();
            if (line) lines.push(line);
          });
          transcriptText = lines.join(" ");
        }
      }
    } catch {
      // Fall back to metadata description if caption track fails
    }
  }

  const combined = [
    `Title: ${title}`,
    `Source URL: ${url.toString()}`,
    description ? `Summary: ${description}` : "",
    transcriptText ? `Transcript:\n${transcriptText}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  if (!transcriptText && !description) {
    return null;
  }

  return {
    sourceFile: sanitizeSourceName(title, url),
    sourceUrl: url.toString(),
    text: combined,
  };
}

/**
 * Fetches a public web page (or YouTube video transcript) with SSRF checks and
 * extracts clean readable text for chunking and embedding.
 */
export async function ingestWebUrl(rawUrl: string): Promise<IngestedUrlContent> {
  const url = await assertSafePublicUrl(rawUrl);

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; AIDocsStudioBot/1.0; +https://localhost)",
      Accept:
        "text/html,application/xhtml+xml,text/plain,text/markdown,application/json;q=0.9",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch URL (HTTP ${res.status}).`);
  }

  const finalUrl = await assertSafePublicUrl(res.url || url.toString());
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  const body = await readResponseWithLimit(res);

  if (
    contentType.includes("text/plain") ||
    contentType.includes("text/markdown")
  ) {
    return {
      sourceFile: sanitizeSourceName("", finalUrl),
      sourceUrl: finalUrl.toString(),
      text: body,
    };
  }

  if (contentType.includes("application/json")) {
    let formatted = body;
    try {
      formatted = JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      // keep raw
    }
    return {
      sourceFile: sanitizeSourceName("", finalUrl),
      sourceUrl: finalUrl.toString(),
      text: formatted,
    };
  }

  // Try YouTube caption extraction if applicable
  if (extractYouTubeVideoId(finalUrl)) {
    const yt = await tryExtractYouTubeContent(finalUrl, body);
    if (yt) return yt;
  }

  // HTML extraction via cheerio
  const $ = cheerio.load(body);
  const title =
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("title").text().trim() ||
    finalUrl.hostname;

  $(
    "script, style, noscript, iframe, svg, nav, footer, aside, form, button"
  ).remove();

  const mainRoot = $("article").first().length
    ? $("article").first()
    : $("main").first().length
    ? $("main").first()
    : $("body");

  const blocks: string[] = [];
  mainRoot.find("h1, h2, h3, h4, p, li, pre, blockquote, td, th").each((_i, el) => {
    const txt = $(el).text().replace(/\s+/g, " ").trim();
    if (txt.length > 0) {
      blocks.push(txt);
    }
  });

  const extracted =
    blocks.length > 0
      ? blocks.join("\n\n")
      : mainRoot.text().replace(/\s+/g, " ").trim();

  if (!extracted) {
    throw new Error("Could not extract readable text from that URL.");
  }

  return {
    sourceFile: sanitizeSourceName(title, finalUrl),
    sourceUrl: finalUrl.toString(),
    text: `Title: ${title}\nURL: ${finalUrl.toString()}\n\n${extracted}`,
  };
}
