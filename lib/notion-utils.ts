const HIDDEN_ROUTE_SLUG_PATTERN = /-type-tester$/i;

export function normalizeSlug(raw: string): string {
  const withoutDomain = raw.trim().replace(/^https?:\/\/[^/]+/i, "");
  const withoutQuery = withoutDomain.split(/[?#]/)[0] ?? "";
  const withLeadingSlash = withoutQuery.startsWith("/")
    ? withoutQuery
    : `/${withoutQuery}`;
  const cleaned = withLeadingSlash.replace(/\/+/g, "/").replace(/\/$/, "");

  return cleaned || "/";
}

export function compactPageId(raw: string): string {
  return raw.replace(/-/g, "").trim().toLowerCase();
}

export function slugFromTitle(title: string): string {
  const normalized = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalizeSlug(normalized ? `/${normalized}` : "/");
}

export function joinRichText(
  items: ReadonlyArray<{ plain_text?: string }> | undefined
): string {
  if (!items || items.length === 0) {
    return "";
  }

  return items.map((item) => item.plain_text ?? "").join("");
}

export function isHiddenRouteSlug(slug: string): boolean {
  return HIDDEN_ROUTE_SLUG_PATTERN.test(slug);
}
