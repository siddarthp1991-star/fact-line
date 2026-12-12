import type { MetricDefinition, MetricFamily } from "./types";

/**
 * Metric catalogue. Metrics that sound alike get separate keys so they are
 * never compared as if they were the same number ("customers" vs "direct
 * customers" vs "brands"). They share a family so they appear side by side.
 */
export const METRICS: MetricDefinition[] = [
  // Customer base
  {
    key: "customers_total",
    family: "customer_base",
    label: "Customers",
    definition: "Total customer accounts, as stated without a narrowing qualifier (often described as 'global customers').",
    unit: "count",
    keyFact: true,
  },
  {
    key: "customers_direct",
    family: "customer_base",
    label: "Direct customers",
    definition: "Customers contracted directly, likely excluding agency- or partner-managed accounts.",
    unit: "count",
    keyFact: false,
  },
  {
    key: "brands_served",
    family: "customer_base",
    label: "Brands served",
    definition: "Distinct brands using the platform. One customer can manage several brands.",
    unit: "count",
    keyFact: true,
  },
  {
    key: "users_professionals",
    family: "customer_base",
    label: "Platform users",
    definition: "Individual people using the product (e.g. 'digital marketing professionals').",
    unit: "count",
    keyFact: true,
  },
  {
    key: "fortune100_customers",
    family: "customer_base",
    label: "Fortune 100 customers",
    definition: "Number of Fortune 100 companies that are customers.",
    unit: "count",
    keyFact: true,
  },
  {
    key: "fortune500_customers",
    family: "customer_base",
    label: "Fortune 500 customers",
    definition: "Number or share of Fortune 500 companies that are customers.",
    unit: "count",
    keyFact: false,
  },

  // Company profile
  {
    key: "employee_count",
    family: "company_profile",
    label: "Employees",
    definition: "Total headcount.",
    unit: "count",
    keyFact: true,
  },
  {
    key: "founded_year",
    family: "company_profile",
    label: "Founded",
    definition: "Year the company was founded.",
    unit: "year",
    keyFact: true,
  },
  {
    key: "headquarters",
    family: "company_profile",
    label: "Headquarters",
    definition: "Location of the company headquarters.",
    unit: "text",
    keyFact: true,
  },
  {
    key: "office_count",
    family: "company_profile",
    label: "Offices",
    definition: "Number of offices worldwide.",
    unit: "count",
    keyFact: false,
  },
  {
    key: "patents_count",
    family: "company_profile",
    label: "Patents",
    definition: "Number of patents granted or filed.",
    unit: "count",
    keyFact: false,
  },
  {
    key: "data_points_processed",
    family: "company_profile",
    label: "Data processed",
    definition: "Volume of data the platform processes (as stated).",
    unit: "text",
    keyFact: false,
  },

  // Leadership
  {
    key: "ceo",
    family: "leadership",
    label: "CEO",
    definition: "Current chief executive officer.",
    unit: "text",
    keyFact: true,
  },
  {
    key: "founder_title",
    family: "leadership",
    label: "Founder's current title",
    definition: "A founder's current role as described on the site (e.g. CEO vs Executive Chairman). Compared per person.",
    unit: "text",
    keyFact: true,
    compare: "per_subject",
    pluralLabel: "founders",
  },
  {
    key: "cto",
    family: "leadership",
    label: "CTO",
    definition: "Current chief technology officer.",
    unit: "text",
    keyFact: false,
  },

  // Products & integrations
  {
    key: "integrations_count",
    family: "product",
    label: "Integrations (count)",
    definition: "Number of integrations, connectors or marketplace apps the company says it offers.",
    unit: "count",
    keyFact: false,
  },
  {
    key: "integration",
    family: "product",
    label: "Integrations",
    definition:
      "Whether a named integration, connector or partner app is offered, and its status (available, beta, coming soon, limited to a plan or edition, deprecated, not available). Compared per integration; a page that does not mention it is not evidence either way.",
    unit: "text",
    keyFact: false,
    compare: "per_subject",
    pluralLabel: "integrations",
  },
  {
    key: "capability",
    family: "product",
    label: "Capabilities",
    definition:
      "Whether a named product capability or feature is offered, and its status (available, beta, coming soon, limited to a plan, product or edition, deprecated, not available). Compared per capability; a page that does not mention it is not evidence either way.",
    unit: "text",
    keyFact: false,
    compare: "per_subject",
    pluralLabel: "capabilities",
  },

  // Recognition
  {
    key: "awards",
    family: "recognition",
    label: "Awards",
    definition: "Named awards, rankings or certifications given by a third party. A list: different awards are not compared.",
    unit: "text",
    keyFact: false,
    compare: "list",
  },
  {
    key: "positioning",
    family: "recognition",
    label: "Positioning statements",
    definition: "Self-descriptions that cannot be checked (\"the leader in…\", \"the industry's only…\"). Shown as opinions, never compared.",
    unit: "text",
    keyFact: false,
    compare: "list",
  },
];

export const METRIC_BY_KEY: Record<string, MetricDefinition> = Object.fromEntries(METRICS.map((m) => [m.key, m]));

export const FAMILY_LABEL: Record<MetricFamily, string> = {
  customer_base: "Customer base",
  company_profile: "Company profile",
  leadership: "Leadership",
  product: "Products & integrations",
  recognition: "Recognition",
};

export function metricLabel(key: string): string {
  return METRIC_BY_KEY[key]?.label ?? key;
}
