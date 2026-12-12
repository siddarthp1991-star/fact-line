/**
 * HTML -> main text. Headings are kept as "## Heading" lines so the extractor
 * can report the section a claim sits under. Boilerplate (nav, footer, scripts,
 * cookie banners) is removed.
 */
import * as cheerio from "cheerio";

export interface PageContent {
  title: string | null;
  statedDate: string | null; // ISO date if the page declares one
  text: string;
}

const BLOCK = "h1,h2,h3,h4,h5,h6,p,li,td,th,blockquote,figcaption,dt,dd,pre";

export function extractPage(html: string): PageContent {
  const $ = cheerio.load(html);

  const title =
    $('meta[property="og:title"]').attr("content")?.trim() || $("title").first().text().trim() || $("h1").first().text().trim() || null;

  const statedDate = findDate($);

  $("script,style,noscript,svg,iframe,template,form,nav,footer,header,aside,button").remove();
  $('[role="navigation"],[role="banner"],[role="contentinfo"],[aria-hidden="true"]').remove();
  $('[class*="cookie" i],[id*="cookie" i],[class*="consent" i],[class*="newsletter" i],[class*="modal" i]').remove();

  // Prefer <main> / <article>, but only if it actually holds most of the page (some sites misuse <main>)
  const bodyLen = normalize($("body").text()).length;
  const root =
    ["main", "article", '[role="main"]']
      .map((sel) => $(sel).first())
      .find((el) => el.length && normalize(el.text()).length >= Math.min(500, bodyLen * 0.3)) ?? $("body");

  const lines: string[] = [];
  const seen = new Set<string>();
  root.find(BLOCK).each((_, el) => {
    // Skip blocks nested inside another block we already emit (e.g. p inside li)
    if ($(el).parents(BLOCK).length) return;
    const tag = el.tagName.toLowerCase();
    const t = normalize($(el).text());
    if (!t || t.length < 2) return;
    const line = /^h[1-6]$/.test(tag) ? `## ${t}` : t;
    if (seen.has(line)) return; // drop repeated blocks (carousels, duplicated mobile menus)
    seen.add(line);
    lines.push(line);
  });

  // Pages built from divs only: fall back to the root text
  if (lines.join(" ").length < 200) {
    const t = normalize(root.text());
    if (t.length > lines.join(" ").length) return { title, statedDate, text: t };
  }
  return { title, statedDate, text: lines.join("\n") };
}

function normalize(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function findDate($: cheerio.CheerioAPI): string | null {
  const meta =
    $('meta[property="article:modified_time"]').attr("content") ||
    $('meta[property="article:published_time"]').attr("content") ||
    $('meta[name="date"]').attr("content") ||
    $('meta[itemprop="dateModified"]').attr("content") ||
    $('meta[itemprop="datePublished"]').attr("content");
  if (meta && isoDate(meta)) return isoDate(meta);
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    try {
      const raw = $(el).text();
      const m = raw.match(/"date(Modified|Published)"\s*:\s*"([^"]+)"/);
      if (m && isoDate(m[2])) return isoDate(m[2]);
    } catch {}
  }
  const t = $("time[datetime]").first().attr("datetime");
  if (t && isoDate(t)) return isoDate(t);
  // Framework data blobs (e.g. Next.js) often carry the schema.org dates with escaped quotes
  for (const el of $("script").toArray()) {
    const m = $(el)
      .text()
      .match(/date(?:Modified|Published)\\*"\s*:\s*\\*"(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  return null;
}

function isoDate(s: string): string | null {
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}
