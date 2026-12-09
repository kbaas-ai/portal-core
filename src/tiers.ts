// Canonical tier matrix — single source of truth for all portals.
//
// To change prices or query allowances: edit TIERS, re-run the Stripe
// bootstrap with --apply, and mirror the change in each portal's RUNBOOK.md.

export type TierSlug =
  | "free"
  | "advisor"
  | "principal"
  // Legacy slugs — kept in TierSlug for Stripe back-compat; not shown in UI.
  | "starter"
  | "standard"
  | "pro"
  | "unlimited";

export type PaidTierSlug = Exclude<TierSlug, "free">;

// AnyTierSlug extends TierSlug with "team" for team/org accounts and
// "enterprise" for enterprise accounts (superset of team — same access + extras).
export type AnyTierSlug = TierSlug | "team" | "business" | "enterprise";

/** The four plans sold (spec 2026-12-04 pricing): what a tier slug buys. */
export type SoldPlan = "free" | "pro" | "business" | "enterprise";

export type TierStatus = "active" | "retired" | "hidden";

export type Pricing =
  | { kind: "flat"; monthlyCents: number; annualCents?: number }
  // seatCents is the yearly per-seat price; monthlySeatCents, when set, is the
  // month-to-month per-seat price (yearly billing gets two months free).
  | { kind: "seat"; seatCents: number; monthlySeatCents?: number; baseCents?: number; minSeats: number; maxSeats?: number; interval: "year" }
  | { kind: "custom" }
  | { kind: "free" };

export type TierConfig = {
  slug: AnyTierSlug;
  displayName: string;
  status: TierStatus;
  pricing: Pricing;
  monthlyQueryLimit: number;
  unlocksProContent: boolean;
  skipStripe?: boolean;
  stripeProductDescription?: string;
  // Derived back-compat mirrors for flat tiers (estimating portal + legacy
  // consumers). Set by the `flat()` builder. Do NOT add new consumers — read
  // `pricing` / `displayPriceCentsFor` instead.
  monthlyPriceCents?: number;
  annualPriceCents?: number;
};

// Builds the flat-tier mirror fields from a single source.
function flat(monthlyCents: number, annualCents?: number): {
  pricing: Pricing; monthlyPriceCents: number; annualPriceCents?: number;
} {
  return {
    pricing: { kind: "flat", monthlyCents, annualCents },
    monthlyPriceCents: monthlyCents,
    annualPriceCents: annualCents,
  };
}

// Active plans for sale. Legacy slugs (starter, standard, pro, unlimited) are
// kept in TierSlug for Stripe back-compat but are not shown in the UI.
// New subscribers should only be on principal or team.
export const TIERS: readonly TierConfig[] = [
  {
    slug: "free", displayName: "Free Trial", status: "hidden",
    pricing: { kind: "free" }, monthlyQueryLimit: 5, unlocksProContent: false,
    skipStripe: true,
  },
  {
    slug: "advisor", displayName: "Advisor", status: "retired",
    ...flat(4900, 49000), monthlyQueryLimit: 50, unlocksProContent: true,
    stripeProductDescription:
      "Advisor: 50 queries/month and the full practitioner content library.",
  },
  {
    // Retired 2026-12-04 (Pro / Business / Enterprise). Existing subscribers keep
    // access and read as Pro.
    slug: "principal", displayName: "Pro", status: "retired",
    ...flat(9900), monthlyQueryLimit: 9999, unlocksProContent: true,
    stripeProductDescription:
      "Principal: unlimited queries, full content library, and every practitioner skill.",
  },
  {
    // Sold as "Pro". The slug stays "team" so existing Stripe subscriptions,
    // comps and Clerk metadata keep working. Repriced 2026-12-09 (value
    // pricing): $29 per user per month, or $290 per user per year.
    slug: "team", displayName: "Pro", status: "active",
    pricing: { kind: "seat", seatCents: 29000, monthlySeatCents: 2900, minSeats: 1, maxSeats: 10, interval: "year" },
    monthlyQueryLimit: 9999, unlocksProContent: true,
    stripeProductDescription:
      "Pro: saved and exported calculations, projects with stage gates, and a shared workspace for 1-10 users.",
  },
  {
    // Sold as "Team" from 2026-12-09 (was "Business"). The slug stays
    // "business" so subscriptions, comps and gates keep working.
    slug: "business", displayName: "Team", status: "active",
    pricing: { kind: "seat", seatCents: 49000, monthlySeatCents: 4900, minSeats: 3, interval: "year" },
    monthlyQueryLimit: 9999, unlocksProContent: true,
    stripeProductDescription:
      "Team: everything in Pro plus engagements and proposals, reporting and automated exports, Smartsheet, Microsoft 365 and Teams, and debriefs. 3+ users.",
  },
  {
    // Quoted per customer: SSO, uploads and knowledge distillation, dedicated
    // tenant, custom apps. Not sold through checkout.
    slug: "enterprise", displayName: "Enterprise", status: "active",
    pricing: { kind: "custom" }, monthlyQueryLimit: 9999, unlocksProContent: true,
    skipStripe: true,
  },
] as const;

export function displayPriceCentsFor(t: TierConfig): number | null {
  switch (t.pricing.kind) {
    case "flat": return t.pricing.monthlyCents;
    case "seat": return t.pricing.seatCents;
    default:     return null;
  }
}

/** Whether a seat count is within the plan's bounds (Pro 1-10, Team 3+). */
export function seatsAllowed(t: TierConfig, seats: number): boolean {
  if (t.pricing.kind !== "seat" || !Number.isInteger(seats)) return false;
  if (seats < Math.max(1, t.pricing.minSeats)) return false;
  return t.pricing.maxSeats == null || seats <= t.pricing.maxSeats;
}

export type BillingInterval = "month" | "year";

/** Per-seat price in cents for the billing interval (null when the plan has no monthly price). */
export function seatCentsFor(t: TierConfig, interval: BillingInterval = "year"): number | null {
  if (t.pricing.kind !== "seat") return null;
  if (interval === "month") return t.pricing.monthlySeatCents ?? null;
  return t.pricing.seatCents;
}

export function seatTotalCents(t: TierConfig, seats: number, interval: BillingInterval = "year"): number {
  if (t.pricing.kind !== "seat") throw new Error(`seatTotalCents: ${t.slug} is not seat-priced`);
  const per = seatCentsFor(t, interval);
  if (per == null) throw new Error(`seatTotalCents: ${t.slug} has no ${interval}ly price`);
  const n = Math.max(seats, t.pricing.minSeats);
  return n * per + (t.pricing.baseCents ?? 0);
}

/**
 * Project Pass (value pricing, 2026-12-09): a one-time purchase for a buyer
 * with a single capital decision. Grants the Pro plan to the buyer for
 * `days`, through a comped_users row of type 'pass', and includes a
 * 60-minute review of the business case.
 */
export const PROJECT_PASS = {
  priceCents: 49900,
  days: 120,
  tier: "team" as AnyTierSlug,
} as const;

/** Reverse trial: every new account gets Team (slug "business") for this many days. */
export const REVERSE_TRIAL = {
  days: 14,
  tier: "business" as AnyTierSlug,
} as const;

export function priceEnvVar(slug: string, interval: "month" | "year"): string {
  const suffix = interval === "year" ? "ANNUAL" : "MONTHLY";
  return `STRIPE_PRICE_SC_${slug.toUpperCase()}_${suffix}`;
}

export function seatPriceEnvVar(slug: string): string {
  return `STRIPE_PRICE_SC_${slug.toUpperCase()}_SEAT_ANNUAL`;
}

// Self-serve checkout only; Enterprise is displayed but quoted.
export const isSellable  = (t: TierConfig): boolean => t.status === "active" && t.pricing.kind !== "custom";
export const isDisplayed = (t: TierConfig): boolean => t.status === "active";

export function getTierDisplayName(slug: TierSlug | string): string {
  // Canonical slugs
  // Plans as sold from 2026-12-04: every individual or team slug reads as Pro.
  const plan = planForTier(slug);
  if (plan === "pro") return "Pro";
  if (plan === "business") return "Team";
  if (plan === "enterprise") return "Enterprise";
  const match = TIERS.find((t) => t.slug === slug);
  return match?.displayName ?? "Free Trial";
}

// Canonical slugs that may be PERSISTED to an account's subscription metadata
// (Clerk user/org). Excludes legacy/variant slugs (starter, pro, unlimited, …):
// callers must persist the canonical form so reads stay unambiguous. Use this
// to validate any hand-set or scripted tier write.
export const WRITABLE_TIER_SLUGS = [
  "free", "advisor", "principal", "team", "business", "enterprise",
] as const satisfies readonly AnyTierSlug[];

export function isWritableTierSlug(slug: string): slug is AnyTierSlug {
  return (WRITABLE_TIER_SLUGS as readonly string[]).includes(slug);
}

/**
 * Validate a tier slug destined for persisted metadata. Returns the slug when
 * canonical; throws on anything else (e.g. the "teams" typo) so writers fail
 * loudly instead of silently storing a value that later normalizes to free.
 */
export function assertWritableTierSlug(slug: string): AnyTierSlug {
  if (!isWritableTierSlug(slug)) {
    throw new Error(
      `Invalid tier slug "${slug}". Expected one of: ${WRITABLE_TIER_SLUGS.join(", ")}.`,
    );
  }
  return slug;
}

// Maps legacy or variant slugs to the canonical active slug.
export function normalizeTierSlug(slug: string): AnyTierSlug {
  if (slug === "advisor") return "advisor";
  if (slug === "principal") return "principal";
  if (slug === "starter" || slug === "standard" || slug === "pro") return "advisor";
  if (slug === "unlimited") return "principal";
  if (slug === "paid") return "advisor"; // binary paid fallback — preserves minimum paid access
  if (slug === "team") return "team";
  if (slug === "business") return "business";
  if (slug === "enterprise") return "enterprise";
  const known = new Set<string>(["free", "advisor", "principal", "team"]);
  return (known.has(slug) ? slug : "free") as AnyTierSlug;
}

export function stripeMetadataFor(t: TierConfig): Record<string, string> {
  return {
    tier_slug: t.slug,
    monthly_query_limit: String(t.monthlyQueryLimit),
    unlocks_pro_content: String(t.unlocksProContent),
  };
}

/**
 * The plan a tier slug buys. Individual and legacy paid slugs (advisor,
 * principal, starter, …) and "team" all read as Pro; unknown slugs grant
 * nothing.
 */
export function planForTier(slug: string | null | undefined): SoldPlan {
  if (!slug) return "free";
  const n = normalizeTierSlug(slug);
  if (n === "enterprise") return "enterprise";
  if (n === "business") return "business";
  if (n === "team" || n === "principal" || n === "advisor") return "pro";
  return "free";
}

const PLAN_RANK: Record<SoldPlan, number> = { free: 0, pro: 1, business: 2, enterprise: 3 };

/** True when the slug's plan is at least `min`. */
export function planAtLeast(slug: string | null | undefined, min: SoldPlan): boolean {
  return PLAN_RANK[planForTier(slug)] >= PLAN_RANK[min];
}
