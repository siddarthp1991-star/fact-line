/**
 * Polite HTTP: identifying User-Agent, timeouts, size cap, no auth, no cookies.
 */
import { USER_AGENT_TOKEN } from "./robots";

export const USER_AGENT = `Mozilla/5.0 (compatible; ${USER_AGENT_TOKEN}/0.1; brand fact database prototype; low-volume, respects robots.txt)`;

/** Minimum gap between requests to the same host */
export const REQUEST_GAP_MS = 1000;

const MAX_BYTES = 3_000_000;
const TIMEOUT_MS = 15_000;

export interface FetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  body: string;
  error?: string;
}

export async function politeFetch(url: string, accept = "text/html,application/xhtml+xml"): Promise<FetchResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept, "accept-language": "en" },
      redirect: "follow",
      signal: ctrl.signal,
      cache: "no-store",
    });
    const contentType = res.headers.get("content-type") ?? "";
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) {
      return { ok: false, status: res.status, finalUrl: res.url, contentType, body: "", error: "Response too large" };
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
      return { ok: false, status: res.status, finalUrl: res.url, contentType, body: "", error: "Response too large" };
    }
    const body = new TextDecoder("utf-8").decode(buf);
    return { ok: res.ok, status: res.status, finalUrl: res.url || url, contentType, body };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "AbortError" ? "Timed out after 15s" : e.message) : String(e);
    return { ok: false, status: 0, finalUrl: url, contentType: "", body: "", error: msg };
  } finally {
    clearTimeout(timer);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
