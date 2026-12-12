/**
 * LLM extraction: page text -> candidate claims (strict JSON schema).
 * The model only proposes; every claim is then checked against the page text
 * (verify.ts) and anything whose excerpt is not found verbatim is rejected.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { METRICS } from "@/lib/model/metrics";

export const EXTRACTION_MODEL = "claude-opus-5-5";
/** Long pages are cut here; the cut is recorded on the source so it is never silent. */
export const MAX_PAGE_CHARS = 40_000;

const metricKeys = METRICS.map((m) => m.key) as [string, ...string[]];

const ClaimSchema = z.object({
  metricKey: z.enum(metricKeys),
  subject: z.string(),
  valueRaw: z.string(),
  valueNum: z.number().nullable(),
  valueText: z.string().nullable(),
  qualifier: z.enum(["exact", "over", "approx", "under"]),
  scopeTerms: z.array(z.string()),
  claimText: z.string(),
  excerpt: z.string(),
  sectionHeading: z.string().nullable(),
  claimType: z.enum(["fact", "opinion"]),
  asOf: z.string().nullable(),
  asOfBasis: z.enum(["stated", "inferred", "unknown"]),
  temporalState: z.enum(["current", "historical", "possibly_stale"]),
  confidence: z.number(),
});

const ExtractionSchema = z.object({ claims: z.array(ClaimSchema) });
export type ExtractedClaim = z.infer<typeof ClaimSchema>;

const SYSTEM_PROMPT = `You extract factual claims that a company makes about itself from one page of its website. The output feeds a fact database where every claim is shown next to its verbatim source text and checked by a person, so precision and faithful quoting matter more than recall.

Extract only claims that map to one of these metrics (use the key exactly):
${METRICS.map((m) => `- ${m.key} (${m.label}): ${m.definition}`).join("\n")}

Look-alike metrics are different keys. "2,400 customers" is customers_total; "1,000 direct customers" is customers_direct; "8,400 brands" is brands_served; "20,000 marketers / professionals / users" is users_professionals. Never merge them. If a number does not fit any key, skip it. Statistics about the market, customers' results or research findings (for example "AI referrals grew 50%") are not claims about the company: skip them.

For each claim:
- subject: the company or person the claim is about, as named on the page.
- valueRaw: the value as written ("over 20,000", "2,400", "Founder and Executive Chairman", "nine").
- valueNum: the number for count / year metrics (20000, 2400, 9), else null. Words count: "nine" is 9, "four" is 4.
- valueText: the text value for text metrics (a name, a title, a city), else null.
- qualifier: "over" for over / more than / N+, "approx" for about / nearly / around / ranges, "under" for fewer than / under, else "exact".
- scopeTerms: words that narrow or change what is counted ("global", "direct", "enterprise", "digital marketing professionals"). Empty if none.
- claimText: one plain sentence restating the claim.
- excerpt: copy a short contiguous span from the page text EXACTLY, character for character, that contains the value (ideally 5 to 30 words, never more than 300 characters). Do not paraphrase, fix typos or add ellipses. The excerpt must include the words that say what the value counts or describes, not the bare number. When a number and its label are on consecutive lines (stat tiles such as "40K+" then "Organizations use the platform"), quote both lines joined by a single space. If you cannot quote it exactly, leave the claim out.
- sectionHeading: the nearest "## " heading above the excerpt, without the "## ", or null.
- claimType: "opinion" for self-descriptions that cannot be checked ("the leading platform", "the industry's only…", "the platform of choice", "best-in-class"); otherwise "fact". Opinions always use metric "positioning". Use "awards" only for a named award, ranking or certification given by a third party ("Deloitte Technology Fast 500", "5-Star Rating in the CRN Partner Program Guide").
- asOf: a date only if the page ties this value to a date ("as of 2024", "in 2007", "Q3 2025"), in ISO form (YYYY, YYYY-MM or YYYY-MM-DD). Do not use today's date. Do not guess.
- asOfBasis: "stated" if the date is written next to the value; "inferred" if you took it from the page's own published / updated date (given below); else "unknown" with asOf null.
- temporalState: "historical" when the sentence describes the past ("In 2007 Jim founded..."; "had 50 employees in 2010"). "possibly_stale" when the value is written in the present tense but sits in a dated or narrative context (a company history, an old press release, a page whose date is years old) so it may no longer be true. Otherwise "current".
- confidence: 0 to 1, how sure you are the claim is extracted and classified correctly.

The page's published / updated date comes from its metadata and is often the date the page was first created. If the text mentions events later than that date, treat the page date as unreliable: do not infer asOf from it and do not mark claims possibly_stale on that basis alone.

Each distinct statement is one claim. If the same value appears twice on the page, extract it once.

Leadership:
- ceo / cto answer "who holds the role": valueRaw and valueText are the person's name as written (e.g. "Anuj Goel"), never the title, and the excerpt must contain the name. If the page shows the title without a name next to it, skip it.
- founder_title is one claim per founder: subject is that founder's name, valueRaw is their title as written ("Co-Founder and CEO"). The excerpt must contain the name.
- On team or leadership cards the name and title are often on consecutive lines ("Anuj Goel" then "Co-Founder and CEO"): quote both lines joined by a single space.

Products, capabilities and integrations (product, solution, platform, integration and pricing pages):
- integration: one claim per named integration, connector or partner app. subject is its name as written, short ("Splunk", "Microsoft Teams", "ServiceNow ITSM"). valueRaw is its status as written ("available", "coming soon", "beta", "Enterprise plan only", "bi-directional"); valueText is exactly one of: available, beta, coming_soon, limited, deprecated, not_available. A plain mention that it is supported is "available"; "limited" is for a named plan, edition or product restriction.
- capability: one claim per named product capability or feature, same fields and statuses. subject is a short noun phrase for the capability ("Malware sandbox", "Case management", "STIX/TAXII sharing"). Skip generic benefits ("faster response", "better visibility").
- integrations_count: a stated number of integrations, connectors or apps ("500+ integrations").
- Never infer that something is missing because the page does not mention it; use not_available only when the page says so.
- Use the same subject wording for the same integration or capability each time. Extract at most 40 integration and capability claims per page, preferring ones with a status other than available and ones named in sentences over bare logo lists.

Press releases and news items describe the date they were published. When the page date is given, set asOf to it with asOfBasis "inferred" for statements in the release, unless the sentence carries its own date.`;

export interface ExtractInput {
  url: string;
  title: string | null;
  statedDate: string | null;
  brandName: string;
  text: string;
}

export interface ExtractOutput {
  claims: ExtractedClaim[];
  truncated: boolean;
  /** Set when the model declined; the page is kept with no claims */
  refused: boolean;
  usage: { input: number; output: number; cacheRead: number };
}

let client: Anthropic | null = null;
function getClient() {
  client ??= new Anthropic();
  return client;
}

export async function extractClaims(input: ExtractInput): Promise<ExtractOutput> {
  const truncated = input.text.length > MAX_PAGE_CHARS;
  const text = truncated ? input.text.slice(0, MAX_PAGE_CHARS) : input.text;

  const response = await getClient().beta.messages.parse({
    model: EXTRACTION_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    output_config: { effort: "medium", format: betaZodOutputFormat(ExtractionSchema) },
    messages: [
      {
        role: "user",
        content: `Company: ${input.brandName}
URL: ${input.url}
Page title: ${input.title ?? "(none)"}
Page published / updated date: ${input.statedDate ?? "(not shown)"}${truncated ? `\nNote: page text was cut to the first ${MAX_PAGE_CHARS} characters.` : ""}

<page_text>
${text}
</page_text>`,
      },
    ],
  });

  const usage = {
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
    cacheRead: response.usage.cache_read_input_tokens ?? 0,
  };
  if (response.stop_reason === "refusal") return { claims: [], truncated, refused: true, usage };
  if (response.stop_reason === "max_tokens") throw new Error("Extraction output was cut off (max_tokens)");
  const parsed = response.parsed_output;
  if (!parsed) throw new Error("Extraction returned no parseable JSON");
  return { claims: parsed.claims, truncated, refused: false, usage };
}
