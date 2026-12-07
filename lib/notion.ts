import "server-only";

import { cache } from "react";
import { unstable_cache } from "next/cache";
import { Client, isFullBlock, isFullPage } from "@notionhq/client";
import type {
  BlockObjectResponse,
  PageObjectResponse,
  RichTextItemResponse,
} from "@notionhq/client/build/src/api-endpoints";
import routeMap from "@/content/route-map.json";
import {
  compactPageId,
  isHiddenRouteSlug,
  joinRichText,
  normalizeSlug,
} from "@/lib/notion-utils";

export type RouteEntry = {
  slug: string;
  pageId: string;
  title?: string;
  description?: string;
  thumbnailUrl?: string;
  thumbnailFallbackUrl?: string;
  source: "database" | "map";
};

export type ChildPageCardSeed = {
  pageId: string;
  slug: string;
  title?: string;
  description?: string;
  thumbnailUrl?: string;
  thumbnailFallbackUrl?: string;
  source?: RouteEntry["source"];
};

export type ChildPageCard = {
  pageId: string;
  slug: string;
  title: string;
  description?: string;
  thumbnailUrl?: string;
  thumbnailFallbackUrl?: string;
};

export type NotionBlock = BlockObjectResponse & {
  children?: NotionBlock[];
};

export type NotionPageData = {
  id: string;
  slug: string;
  title: string;
  description?: string;
  lastEditedTime?: string;
  blocks: NotionBlock[];
};

type TimedCacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const notion = process.env.NOTION_TOKEN
  ? new Client({ auth: process.env.NOTION_TOKEN })
  : null;

const slugPropertyName = process.env.NOTION_SLUG_PROPERTY ?? "Slug";
const publishedPropertyName = process.env.NOTION_PUBLISHED_PROPERTY ?? "Published";
const descriptionPropertyName =
  process.env.NOTION_DESCRIPTION_PROPERTY ?? "Description";
const thumbnailPropertyName =
  process.env.NOTION_THUMBNAIL_PROPERTY ?? "Thumbnail";
const rawCacheTtlSeconds = Number(process.env.NOTION_CACHE_TTL_SECONDS ?? "900");
const notionCacheTtlSeconds =
  Number.isFinite(rawCacheTtlSeconds) && rawCacheTtlSeconds >= 0
    ? rawCacheTtlSeconds
    : 900;
const rawNotionMaxRetries = Number(process.env.NOTION_MAX_RETRIES ?? "4");
const notionMaxRetries =
  Number.isFinite(rawNotionMaxRetries) && rawNotionMaxRetries >= 1
    ? Math.floor(rawNotionMaxRetries)
    : 4;
const rawNotionRetryBaseDelayMs = Number(
  process.env.NOTION_RETRY_BASE_DELAY_MS ?? "750"
);
const notionRetryBaseDelayMs =
  Number.isFinite(rawNotionRetryBaseDelayMs) && rawNotionRetryBaseDelayMs >= 0
    ? rawNotionRetryBaseDelayMs
    : 750;
const notionCacheTtlMs = notionCacheTtlSeconds * 1000;
const rawChildBlockFetchConcurrency = Number(
  process.env.NOTION_CHILD_BLOCK_FETCH_CONCURRENCY ?? "4"
);
const childBlockFetchConcurrency =
  Number.isFinite(rawChildBlockFetchConcurrency) && rawChildBlockFetchConcurrency >= 1
    ? Math.floor(rawChildBlockFetchConcurrency)
    : 4;
export const NOTION_ROUTES_TAG = "notion-routes";
export const NOTION_PAGES_TAG = "notion-pages";
export type NotionImageKind = "block" | "page";

const NOTION_IMAGE_URL_CACHE_TTL_SECONDS = 45 * 60;
const NOTION_IMAGE_URL_CACHE_TTL_MS = NOTION_IMAGE_URL_CACHE_TTL_SECONDS * 1000;
const ALLOWED_NOTION_IMAGE_HOSTS = new Set([
  "secure.notion-static.com",
  "prod-files-secure.s3.us-west-2.amazonaws.com",
]);

let routesCache: TimedCacheEntry<RouteEntry[]> | undefined;
const pageCache = new Map<string, TimedCacheEntry<NotionPageData | null>>();
let routesRefreshPromise: Promise<RouteEntry[]> | undefined;
const pageRefreshPromises = new Map<string, Promise<NotionPageData | null>>();
const childPageCardCache = new Map<string, TimedCacheEntry<ChildPageCard>>();
const childPageCardRefreshPromises = new Map<string, Promise<ChildPageCard>>();
const notionImageUrlCache = new Map<string, TimedCacheEntry<string>>();
const notionImageUrlRefreshPromises = new Map<string, Promise<string | null>>();
const ASSETS_PAGE_ID = "30cbdd8702e080b3851ac635358f809f";
const ASSETS_PAGE_SLUG = "/ta";

function getNotionClient(): Client {
  if (!notion) {
    throw new Error(
      "NOTION_TOKEN is missing. Add it to .env.local before running the site."
    );
  }
  return notion;
}

export function normalizePageId(raw: string): string {
  const trimmed = raw.trim();
  const compact = compactPageId(trimmed);

  if (compact.length === 32) {
    return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
  }

  return trimmed;
}

function readTimedCache<T>(entry: TimedCacheEntry<T> | undefined): T | undefined {
  if (!entry) {
    return undefined;
  }

  if (Date.now() >= entry.expiresAt) {
    return undefined;
  }

  return entry.value;
}

function readStaleTimedCache<T>(entry: TimedCacheEntry<T> | undefined): T | undefined {
  return entry?.value;
}

function createTimedCacheEntry<T>(value: T): TimedCacheEntry<T> {
  return {
    value,
    expiresAt: Date.now() + notionCacheTtlMs,
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getHeaderValue(
  headers: Headers | Record<string, string> | undefined,
  name: string
): string | undefined {
  if (!headers) {
    return undefined;
  }

  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }

  const record = headers as Record<string, string>;
  const matchedKey = Object.keys(record).find(
    (key) => key.toLowerCase() === name.toLowerCase()
  );

  return matchedKey ? record[matchedKey] : undefined;
}

function getRetryAfterDelayMs(error: unknown): number | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const retryAfter = getHeaderValue(
    (error as { headers?: Headers | Record<string, string> }).headers,
    "retry-after"
  );
  if (!retryAfter) {
    return undefined;
  }

  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }

  const parsedDate = Date.parse(retryAfter);
  if (Number.isNaN(parsedDate)) {
    return undefined;
  }

  return Math.max(parsedDate - Date.now(), 0);
}

function isRetriableNotionError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const status =
    typeof (error as { status?: unknown }).status === "number"
      ? ((error as { status: number }).status)
      : undefined;
  const code =
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : undefined;

  if (code === "rate_limited") {
    return true;
  }

  if (status === 408 || status === 409 || status === 425 || status === 429) {
    return true;
  }

  return typeof status === "number" && status >= 500;
}

function getRetryDelayMs(error: unknown, attempt: number): number {
  const retryAfterDelay = getRetryAfterDelayMs(error);
  if (retryAfterDelay !== undefined) {
    return retryAfterDelay;
  }

  const exponentialDelay = notionRetryBaseDelayMs * 2 ** Math.max(attempt - 1, 0);
  return Math.min(exponentialDelay, 10_000);
}

async function withNotionRetry<T>(
  label: string,
  operation: () => Promise<T>
): Promise<T> {
  let attempt = 1;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetriableNotionError(error) || attempt >= notionMaxRetries) {
        throw error;
      }

      const status =
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status
          : undefined;
      const code =
        typeof (error as { code?: unknown }).code === "string"
          ? (error as { code: string }).code
          : undefined;
      const delayMs = getRetryDelayMs(error, attempt);

      console.warn(
        `Transient Notion error during ${label}; retrying in ${delayMs}ms (attempt ${attempt}/${notionMaxRetries - 1} retries).`,
        { status, code }
      );

      await wait(delayMs);
      attempt += 1;
    }
  }
}

export function notionPageTag(slugInput: string): string {
  return `notion-page:${normalizeSlug(slugInput)}`;
}

export function slugFromSegments(segments?: string[]): string {
  if (!segments || segments.length === 0) {
    return "/";
  }

  return normalizeSlug(segments.join("/"));
}

export function getSiteUrl(): string {
  const fallback = "https://aex.design";
  const raw = process.env.SITE_URL?.trim();

  if (!raw) {
    return fallback;
  }

  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

export function invalidateNotionCache(slugInput?: string): void {
  routesCache = undefined;
  childPageCardCache.clear();
  notionImageUrlCache.clear();

  if (typeof slugInput === "string" && slugInput.trim().length > 0) {
    const slug = normalizeSlug(slugInput);
    pageCache.delete(slug);
    return;
  }

  pageCache.clear();
}

function plainText(richText: RichTextItemResponse[] | undefined): string {
  return joinRichText(richText);
}

type NotionProperties = PageObjectResponse["properties"];
type NotionProperty = NotionProperties[string];

type StaticRouteMapEntry = {
  slug?: unknown;
  pageId?: unknown;
  title?: unknown;
  description?: unknown;
  thumbnailUrl?: unknown;
  thumbnail?: unknown;
  thumbnailFallbackUrl?: unknown;
};

function findProperty(
  properties: NotionProperties,
  preferredName: string,
  fallbacks: string[]
): NotionProperty | undefined {
  const names = [preferredName, ...fallbacks].filter(Boolean);

  for (const name of names) {
    if (name in properties) {
      return properties[name];
    }

    const foundKey = Object.keys(properties).find(
      (key) => key.toLowerCase() === name.toLowerCase()
    );

    if (foundKey) {
      return properties[foundKey];
    }
  }

  return undefined;
}

function getPropertyText(
  property: NotionProperty | undefined
): string | undefined {
  if (!property) {
    return undefined;
  }

  switch (property.type) {
    case "title":
      return plainText(property.title).trim() || undefined;
    case "rich_text":
      return plainText(property.rich_text).trim() || undefined;
    case "url":
      return property.url ?? undefined;
    case "email":
      return property.email ?? undefined;
    case "phone_number":
      return property.phone_number ?? undefined;
    case "select":
      return property.select?.name ?? undefined;
    case "status":
      return property.status?.name ?? undefined;
    case "number":
      return typeof property.number === "number"
        ? String(property.number)
        : undefined;
    default:
      return undefined;
  }
}

function getPropertyFileUrl(
  property: NotionProperty | undefined
): string | undefined {
  if (!property) {
    return undefined;
  }

  if (property.type === "files") {
    const [firstFile] = Array.isArray(property.files) ? property.files : [];
    if (!firstFile) {
      return undefined;
    }

    if (firstFile.type === "external") {
      return firstFile.external?.url ?? undefined;
    }

    if (firstFile.type === "file") {
      return firstFile.file?.url ?? undefined;
    }

    return undefined;
  }

  if (property.type === "url") {
    return property.url ?? undefined;
  }

  return undefined;
}

function getFirstFilesPropertyUrl(
  properties: NotionProperties
): string | undefined {
  for (const value of Object.values(properties)) {
    if (value?.type !== "files") {
      continue;
    }

    const propertyUrl = getPropertyFileUrl(value);
    if (propertyUrl) {
      return propertyUrl;
    }
  }

  return undefined;
}

export function normalizeUpstreamImageUrl(
  raw: string | null | undefined
): string | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") {
      return null;
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
      ALLOWED_NOTION_IMAGE_HOSTS.has(hostname) ||
      hostname.endsWith(".notion-static.com")
    ) {
      return parsed.toString();
    }

    return null;
  } catch {
    return null;
  }
}

export function rememberNotionImageUrl(
  id: string,
  rawUrl: string | null | undefined
): void {
  const normalizedUrl = normalizeUpstreamImageUrl(rawUrl);
  if (!normalizedUrl) {
    return;
  }

  notionImageUrlCache.set(normalizePageId(id), {
    value: normalizedUrl,
    expiresAt: Date.now() + NOTION_IMAGE_URL_CACHE_TTL_MS,
  });
}

export function getRememberedNotionImageUrl(id: string): string | undefined {
  return readTimedCache(notionImageUrlCache.get(normalizePageId(id)));
}

export function forgetNotionImageUrl(id: string): void {
  notionImageUrlCache.delete(normalizePageId(id));
}

function buildNotionImageProxyUrl(
  blockId: string,
  kind?: NotionImageKind
): string {
  const proxyPath = `/api/notion-image/${encodeURIComponent(blockId)}`;
  if (!kind) {
    return proxyPath;
  }

  return `${proxyPath}?kind=${kind}`;
}

function resolveCardThumbnailSources(
  pageId: string,
  sourceUrl: string
): {
  primaryUrl: string;
  fallbackUrl?: string;
} {
  const normalizedNotionUrl = normalizeUpstreamImageUrl(sourceUrl);
  if (normalizedNotionUrl) {
    rememberNotionImageUrl(pageId, normalizedNotionUrl);
    return {
      primaryUrl: buildNotionImageProxyUrl(pageId, "page"),
    };
  }

  return {
    primaryUrl: sourceUrl,
  };
}

function resolveCardImagePrimarySrc(block: NotionBlock): string | undefined {
  if (block.type !== "image") {
    return undefined;
  }

  if (block.image.type === "external") {
    return block.image.external.url;
  }

  rememberNotionImageUrl(block.id, block.image.file.url);
  return buildNotionImageProxyUrl(block.id, "block");
}

function getPropertyCheckbox(
  property: NotionProperty | undefined,
  fallback = true
): boolean {
  if (!property) {
    return fallback;
  }

  if (property.type === "checkbox") {
    return Boolean(property.checkbox);
  }

  const asText = getPropertyText(property);
  if (!asText) {
    return fallback;
  }

  return ["1", "true", "yes", "y", "published", "live"].includes(
    asText.toLowerCase()
  );
}

function extractTitle(page: PageObjectResponse): string {
  for (const value of Object.values(page.properties)) {
    if (value?.type === "title") {
      const title = plainText(value.title).trim();
      if (title) {
        return title;
      }
    }
  }

  return "Untitled";
}

function extractDescription(page: PageObjectResponse): string | undefined {
  const descriptionProperty = findProperty(
    page.properties,
    descriptionPropertyName,
    ["description", "Description", "Summary", "Excerpt"]
  );

  return getPropertyText(descriptionProperty);
}

function extractThumbnailSources(page: PageObjectResponse): {
  thumbnailUrl?: string;
  thumbnailFallbackUrl?: string;
} {
  const thumbnailProperty = findProperty(
    page.properties,
    thumbnailPropertyName,
    ["thumbnail", "Thumbnail", "Card Thumbnail", "Preview", "Image"]
  );
  const propertyUrl = getPropertyFileUrl(thumbnailProperty);

  if (propertyUrl) {
    const { primaryUrl, fallbackUrl } = resolveCardThumbnailSources(
      page.id,
      propertyUrl
    );
    return {
      thumbnailUrl: primaryUrl,
      thumbnailFallbackUrl: fallbackUrl,
    };
  }

  const firstFilesPropertyUrl = getFirstFilesPropertyUrl(page.properties);
  if (firstFilesPropertyUrl) {
    const { primaryUrl, fallbackUrl } = resolveCardThumbnailSources(
      page.id,
      firstFilesPropertyUrl
    );
    return {
      thumbnailUrl: primaryUrl,
      thumbnailFallbackUrl: fallbackUrl,
    };
  }

  if (page.cover?.type === "external") {
    const { primaryUrl, fallbackUrl } = resolveCardThumbnailSources(
      page.id,
      page.cover.external.url
    );
    return {
      thumbnailUrl: primaryUrl,
      thumbnailFallbackUrl: fallbackUrl,
    };
  }

  if (page.cover?.type === "file") {
    const { primaryUrl, fallbackUrl } = resolveCardThumbnailSources(
      page.id,
      page.cover.file.url
    );
    return {
      thumbnailUrl: primaryUrl,
      thumbnailFallbackUrl: fallbackUrl,
    };
  }

  return {};
}

function buildChildPageCard(seed: ChildPageCardSeed): ChildPageCard {
  const normalizedTitle = seed.title?.trim();
  const normalizedDescription = seed.description?.trim();
  const normalizedThumbnailUrl = seed.thumbnailUrl?.trim();
  const normalizedThumbnailFallbackUrl = seed.thumbnailFallbackUrl?.trim();

  return {
    pageId: normalizePageId(seed.pageId),
    slug: normalizeSlug(seed.slug),
    title: normalizedTitle && normalizedTitle.length > 0 ? normalizedTitle : "Untitled",
    description:
      normalizedDescription && normalizedDescription.length > 0
        ? normalizedDescription
        : undefined,
    thumbnailUrl:
      normalizedThumbnailUrl && normalizedThumbnailUrl.length > 0
        ? normalizedThumbnailUrl
        : undefined,
    thumbnailFallbackUrl:
      normalizedThumbnailFallbackUrl && normalizedThumbnailFallbackUrl.length > 0
        ? normalizedThumbnailFallbackUrl
        : undefined,
  };
}

function mergeChildPageCard(
  card: ChildPageCard,
  seed: ChildPageCardSeed
): ChildPageCard {
  const normalizedSeedTitle = seed.title?.trim();
  const normalizedSeedDescription = seed.description?.trim();
  const normalizedSeedThumbnailUrl = seed.thumbnailUrl?.trim();
  const normalizedSeedThumbnailFallbackUrl = seed.thumbnailFallbackUrl?.trim();

  return {
    pageId: normalizePageId(seed.pageId),
    slug: normalizeSlug(seed.slug),
    title:
      card.title ||
      (normalizedSeedTitle && normalizedSeedTitle.length > 0
        ? normalizedSeedTitle
        : "Untitled"),
    description:
      card.description ??
      (normalizedSeedDescription && normalizedSeedDescription.length > 0
        ? normalizedSeedDescription
        : undefined),
    thumbnailUrl:
      card.thumbnailUrl ??
      (normalizedSeedThumbnailUrl && normalizedSeedThumbnailUrl.length > 0
        ? normalizedSeedThumbnailUrl
        : undefined),
    thumbnailFallbackUrl:
      card.thumbnailFallbackUrl ??
      (normalizedSeedThumbnailFallbackUrl &&
      normalizedSeedThumbnailFallbackUrl.length > 0
        ? normalizedSeedThumbnailFallbackUrl
        : undefined),
  };
}

function extractCardDescriptionFromBlocks(
  blocks: NotionBlock[]
): string | undefined {
  for (const block of blocks) {
    if (block.type !== "paragraph") {
      continue;
    }

    const text = plainText(block.paragraph.rich_text).trim();
    if (text.length > 0) {
      return text;
    }
  }

  return undefined;
}

function extractCardThumbnailFromBlocks(blocks: NotionBlock[]): {
  thumbnailUrl?: string;
  thumbnailFallbackUrl?: string;
} {
  for (const block of blocks) {
    if (block.type !== "image") {
      continue;
    }

    return {
      thumbnailUrl: resolveCardImagePrimarySrc(block),
    };
  }

  return {};
}

function dedupeRoutes(routes: RouteEntry[]): RouteEntry[] {
  const bySlug = new Map<string, RouteEntry>();

  for (const route of routes) {
    if (!bySlug.has(route.slug)) {
      bySlug.set(route.slug, route);
    }
  }

  return Array.from(bySlug.values())
    .filter((route) => !isHiddenRouteSlug(route.slug))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

function loadStaticRoutes(): RouteEntry[] {
  const staticEntries = Array.isArray(routeMap)
    ? (routeMap as StaticRouteMapEntry[])
    : [];

  const entries: RouteEntry[] = staticEntries
    .map((entry) => {
      const pageId = typeof entry.pageId === "string" ? entry.pageId.trim() : "";
      const normalizedPageId = pageId ? normalizePageId(pageId) : "";
      const slug =
        normalizedPageId === normalizePageId(ASSETS_PAGE_ID)
          ? ASSETS_PAGE_SLUG
          : typeof entry.slug === "string"
            ? normalizeSlug(entry.slug)
            : "";

      if (!slug || !pageId) {
        return null;
      }

      return {
        slug,
        pageId: normalizedPageId,
        title: typeof entry.title === "string" ? entry.title : undefined,
        description:
          typeof entry.description === "string" ? entry.description : undefined,
        thumbnailUrl:
          typeof entry.thumbnailUrl === "string"
            ? entry.thumbnailUrl
            : typeof entry.thumbnail === "string"
              ? entry.thumbnail
              : undefined,
        thumbnailFallbackUrl:
          typeof entry.thumbnailFallbackUrl === "string"
            ? entry.thumbnailFallbackUrl
            : undefined,
        source: "map" as const,
      };
    })
    .filter(Boolean) as RouteEntry[];

  const homePageId = process.env.NOTION_HOME_PAGE_ID?.trim();
  if (homePageId && !entries.some((route) => route.slug === "/")) {
    entries.unshift({
      slug: "/",
      pageId: normalizePageId(homePageId),
      source: "map",
    });
  }

  return dedupeRoutes(entries);
}

async function loadDatabaseRoutes(): Promise<RouteEntry[]> {
  const databaseId = process.env.NOTION_DATABASE_ID?.trim();
  if (!databaseId) {
    return [];
  }

  const client = getNotionClient();
  const routes: RouteEntry[] = [];
  let cursor: string | undefined;

  do {
    const response = await withNotionRetry("database route query", () =>
      client.databases.query({
        database_id: normalizePageId(databaseId),
        start_cursor: cursor,
        page_size: 100,
      })
    );

    for (const result of response.results) {
      if (!isFullPage(result) || result.object !== "page") {
        continue;
      }

      const normalizedPageId = normalizePageId(result.id);
      const isAssetsPage = normalizedPageId === normalizePageId(ASSETS_PAGE_ID);
      const properties = result.properties;
      const slugProperty = findProperty(properties, slugPropertyName, ["slug", "Slug"]);
      const publishedProperty = findProperty(properties, publishedPropertyName, [
        "published",
        "Published",
        "live",
        "Live",
      ]);

      const slugValue = getPropertyText(slugProperty);
      if (!slugValue && !isAssetsPage) {
        continue;
      }

      const slug = isAssetsPage
        ? ASSETS_PAGE_SLUG
        : normalizeSlug(slugValue as string);
      if (isHiddenRouteSlug(slug)) {
        continue;
      }

      if (!getPropertyCheckbox(publishedProperty, true)) {
        continue;
      }

      const descriptionProperty = findProperty(
        properties,
        descriptionPropertyName,
        ["description", "Description", "Summary", "Excerpt"]
      );
      const { thumbnailUrl, thumbnailFallbackUrl } = extractThumbnailSources(
        result
      );

      routes.push({
        slug,
        pageId: normalizedPageId,
        title: extractTitle(result),
        description: getPropertyText(descriptionProperty),
        thumbnailUrl,
        thumbnailFallbackUrl,
        source: "database",
      });
    }

    cursor = response.has_more ? response.next_cursor ?? undefined : undefined;
  } while (cursor);

  return dedupeRoutes(routes);
}

async function getRoutesWithProcessCache(): Promise<RouteEntry[]> {
  const cachedRoutes = readTimedCache(routesCache);
  if (cachedRoutes !== undefined) {
    return cachedRoutes;
  }

  const staleRoutes = readStaleTimedCache(routesCache);
  if (staleRoutes !== undefined) {
    if (!routesRefreshPromise) {
      routesRefreshPromise = refreshRoutes().finally(() => {
        routesRefreshPromise = undefined;
      });
    }

    return staleRoutes;
  }

  if (!routesRefreshPromise) {
    routesRefreshPromise = refreshRoutes().finally(() => {
      routesRefreshPromise = undefined;
    });
  }

  return routesRefreshPromise;
}

const getPersistentRoutes = unstable_cache(
  async (): Promise<RouteEntry[]> => getRoutesWithProcessCache(),
  [NOTION_ROUTES_TAG],
  {
    revalidate: notionCacheTtlSeconds,
    tags: [NOTION_ROUTES_TAG],
  }
);

export async function getRoutes(): Promise<RouteEntry[]> {
  return getPersistentRoutes();
}

async function refreshChildPageCard(seed: ChildPageCardSeed): Promise<ChildPageCard> {
  const pageId = normalizePageId(seed.pageId);
  const staleCard = readStaleTimedCache(childPageCardCache.get(pageId));
  const fallbackCard = staleCard ?? buildChildPageCard(seed);

  try {
    const page = await getPageBySlug(seed.slug);

    if (!page) {
      childPageCardCache.set(pageId, createTimedCacheEntry(fallbackCard));
      return fallbackCard;
    }

    const { thumbnailUrl, thumbnailFallbackUrl } =
      extractCardThumbnailFromBlocks(page.blocks);
    const card: ChildPageCard = {
      pageId,
      slug: normalizeSlug(page.slug),
      title: page.title.trim() || fallbackCard.title,
      description:
        extractCardDescriptionFromBlocks(page.blocks) ??
        page.description ??
        fallbackCard.description,
      thumbnailUrl: thumbnailUrl ?? fallbackCard.thumbnailUrl,
      thumbnailFallbackUrl:
        thumbnailFallbackUrl ?? fallbackCard.thumbnailFallbackUrl,
    };

    childPageCardCache.set(pageId, createTimedCacheEntry(card));
    return card;
  } catch (error) {
    console.error("Failed to load child page card metadata:", seed.slug, error);
    childPageCardCache.set(pageId, createTimedCacheEntry(fallbackCard));
    return fallbackCard;
  }
}

async function getChildPageCard(seed: ChildPageCardSeed): Promise<ChildPageCard> {
  const pageId = normalizePageId(seed.pageId);
  const cachedCard = readTimedCache(childPageCardCache.get(pageId));
  if (cachedCard !== undefined) {
    return mergeChildPageCard(cachedCard, seed);
  }

  const staleCard = readStaleTimedCache(childPageCardCache.get(pageId));
  if (staleCard !== undefined) {
    if (!childPageCardRefreshPromises.has(pageId)) {
      childPageCardRefreshPromises.set(
        pageId,
        refreshChildPageCard(seed).finally(() => {
          childPageCardRefreshPromises.delete(pageId);
        })
      );
    }

    return mergeChildPageCard(staleCard, seed);
  }

  if (!childPageCardRefreshPromises.has(pageId)) {
    childPageCardRefreshPromises.set(
      pageId,
      refreshChildPageCard(seed).finally(() => {
        childPageCardRefreshPromises.delete(pageId);
      })
    );
  }

  const card = await (childPageCardRefreshPromises.get(pageId) as Promise<ChildPageCard>);
  return mergeChildPageCard(card, seed);
}

export async function getChildPageCards(
  seeds: ChildPageCardSeed[]
): Promise<ChildPageCard[]> {
  const dedupedSeeds = Array.from(
    new Map(
      seeds
        .filter(
          (seed) =>
            seed &&
            typeof seed.pageId === "string" &&
            seed.pageId.trim().length > 0 &&
            typeof seed.slug === "string" &&
            seed.slug.trim().length > 0
        )
        .map((seed) => [normalizePageId(seed.pageId), seed])
    ).values()
  );

  if (dedupedSeeds.length === 0) {
    return [];
  }

  const results = new Array<ChildPageCard>(dedupedSeeds.length);
  let cursor = 0;
  const workerCount = Math.min(childBlockFetchConcurrency, dedupedSeeds.length);

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;

      if (index >= dedupedSeeds.length) {
        return;
      }

      results[index] = await getChildPageCard(dedupedSeeds[index]);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function refreshRoutes(): Promise<RouteEntry[]> {
  try {
    let routes: RouteEntry[];

    if (process.env.NOTION_DATABASE_ID) {
      try {
        const databaseRoutes = await loadDatabaseRoutes();
        if (databaseRoutes.length > 0) {
          routes = databaseRoutes;
        } else {
          routes = loadStaticRoutes();
        }
      } catch (error) {
        console.error("Failed to load routes from Notion database:", error);
        routes = loadStaticRoutes();
      }
    } else {
      routes = loadStaticRoutes();
    }

    routesCache = createTimedCacheEntry(routes);
    return routes;
  } catch (error) {
    console.error("Failed to refresh routes:", error);

    const staleRoutes = readStaleTimedCache(routesCache);
    if (staleRoutes !== undefined) {
      return staleRoutes;
    }

    const fallbackRoutes = loadStaticRoutes();
    routesCache = createTimedCacheEntry(fallbackRoutes);
    return fallbackRoutes;
  }
}

async function hydrateChildBlocks(blocks: NotionBlock[]): Promise<void> {
  const withChildren = blocks.filter((block) => block.has_children);
  if (withChildren.length === 0) {
    return;
  }

  let cursor = 0;
  const workerCount = Math.min(childBlockFetchConcurrency, withChildren.length);

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;

      if (index >= withChildren.length) {
        return;
      }

      const block = withChildren[index];
      block.children = await loadBlocks(block.id);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

async function loadBlocks(blockId: string): Promise<NotionBlock[]> {
  const client = getNotionClient();
  const blocks: NotionBlock[] = [];
  let cursor: string | undefined;

  do {
    const response = await withNotionRetry(`block children fetch (${blockId})`, () =>
      client.blocks.children.list({
        block_id: blockId,
        start_cursor: cursor,
        page_size: 100,
      })
    );

    const currentPageBlocks: NotionBlock[] = [];

    for (const result of response.results) {
      if (!isFullBlock(result) || result.object !== "block") {
        continue;
      }

      if (result.type === "image" && result.image.type === "file") {
        rememberNotionImageUrl(result.id, result.image.file.url);
      }

      const block: NotionBlock = { ...result };
      currentPageBlocks.push(block);
    }

    await hydrateChildBlocks(currentPageBlocks);
    blocks.push(...currentPageBlocks);

    cursor = response.has_more ? response.next_cursor ?? undefined : undefined;
  } while (cursor);

  return blocks;
}

async function refreshPage(slug: string): Promise<NotionPageData | null> {
  const stalePage = readStaleTimedCache(pageCache.get(slug));

  let routes: RouteEntry[];
  try {
    routes = await getRoutes();
  } catch (error) {
    console.error("Failed to load routes while resolving slug:", slug, error);
    if (stalePage !== undefined) {
      return stalePage;
    }

    throw error;
  }

  const route =
    routes.find((entry) => entry.slug === slug) ??
    (slug === ASSETS_PAGE_SLUG
      ? ({
          slug: ASSETS_PAGE_SLUG,
          pageId: normalizePageId(ASSETS_PAGE_ID),
          source: "map",
        } satisfies RouteEntry)
      : undefined);

  if (!route) {
    pageCache.set(slug, createTimedCacheEntry(null));
    return null;
  }

  try {
    const client = getNotionClient();

    if (stalePage && stalePage.id === route.pageId) {
      const pageResponse = await withNotionRetry(`page fetch (${slug})`, () =>
        client.pages.retrieve({ page_id: route.pageId })
      );

      if (!isFullPage(pageResponse) || pageResponse.object !== "page") {
        pageCache.set(slug, createTimedCacheEntry(null));
        return null;
      }

      const blocksUnchanged = stalePage.lastEditedTime === pageResponse.last_edited_time;
      const blocks = blocksUnchanged ? stalePage.blocks : await loadBlocks(route.pageId);

      const page: NotionPageData = {
        id: pageResponse.id,
        slug: route.slug,
        title: route.title ?? extractTitle(pageResponse),
        description: route.description ?? extractDescription(pageResponse),
        lastEditedTime: pageResponse.last_edited_time,
        blocks,
      };

      pageCache.set(slug, createTimedCacheEntry(page));
      return page;
    }

    const [pageResponse, blocks] = await Promise.all([
      withNotionRetry(`page fetch (${slug})`, () =>
        client.pages.retrieve({ page_id: route.pageId })
      ),
      loadBlocks(route.pageId),
    ]);

    if (!isFullPage(pageResponse) || pageResponse.object !== "page") {
      pageCache.set(slug, createTimedCacheEntry(null));
      return null;
    }

    const page: NotionPageData = {
      id: pageResponse.id,
      slug: route.slug,
      title: route.title ?? extractTitle(pageResponse),
      description: route.description ?? extractDescription(pageResponse),
      lastEditedTime: pageResponse.last_edited_time,
      blocks,
    };

    pageCache.set(slug, createTimedCacheEntry(page));
    return page;
  } catch (error) {
    console.error("Failed to load Notion page by slug:", slug, error);
    if (stalePage !== undefined) {
      return stalePage;
    }

    throw error;
  }
}

async function getPageBySlugWithProcessCache(
  slug: string
): Promise<NotionPageData | null> {
  const pageCacheEntry = pageCache.get(slug);
  const cachedPage = readTimedCache(pageCacheEntry);
  if (cachedPage !== undefined) {
    return cachedPage;
  }

  const stalePage = readStaleTimedCache(pageCacheEntry);
  if (stalePage !== undefined) {
    if (!pageRefreshPromises.has(slug)) {
      pageRefreshPromises.set(
        slug,
        refreshPage(slug).finally(() => {
          pageRefreshPromises.delete(slug);
        })
      );
    }
    return stalePage;
  }

  if (!pageRefreshPromises.has(slug)) {
    pageRefreshPromises.set(
      slug,
      refreshPage(slug).finally(() => {
        pageRefreshPromises.delete(slug);
      })
    );
  }

  return pageRefreshPromises.get(slug) as Promise<NotionPageData | null>;
}

export async function getPageBySlug(slugInput: string): Promise<NotionPageData | null> {
  const slug = normalizeSlug(slugInput);

  return unstable_cache(
    async () => getPageBySlugWithProcessCache(slug),
    ["notion-page", slug],
    {
      revalidate: notionCacheTtlSeconds,
      tags: [NOTION_PAGES_TAG, notionPageTag(slug)],
    }
  )();
}

export async function getAllSlugs(): Promise<string[]> {
  const routes = await getRoutes();
  return routes.map((route) => route.slug);
}

function collectChildPageIdsFromBlocks(blocks: NotionBlock[]): string[] {
  const ids: string[] = [];

  function walk(currentBlocks: NotionBlock[]): void {
    for (const block of currentBlocks) {
      if (block.type === "child_page") {
        ids.push(normalizePageId(block.id));
      }

      if (block.children?.length) {
        walk(block.children);
      }
    }
  }

  walk(blocks);
  return ids;
}

const getPersistentChildPageCardSourceIds = unstable_cache(
  async (): Promise<string[]> => {
    const parentSlugs = ["/da", "/ta", "/archive"];
    const parentPages = await Promise.all(
      parentSlugs.map((slug) =>
        getPageBySlugWithProcessCache(slug).catch(() => null)
      )
    );
    const ids = new Set<string>();

    for (const parentPage of parentPages) {
      if (!parentPage) {
        continue;
      }

      for (const id of collectChildPageIdsFromBlocks(parentPage.blocks)) {
        ids.add(id);
      }
    }

    return Array.from(ids);
  },
  ["notion-child-page-card-source-ids"],
  {
    revalidate: notionCacheTtlSeconds,
    tags: [
      NOTION_PAGES_TAG,
      notionPageTag("/da"),
      notionPageTag("/ta"),
      notionPageTag("/archive"),
    ],
  }
);

export const getChildPageCardSourceIds = cache(async (): Promise<Set<string>> => {
  const ids = await getPersistentChildPageCardSourceIds();
  return new Set(ids);
});

function resolvePageHostedImageUrl(pageResponse: PageObjectResponse): string | null {
  const properties = pageResponse.properties;
  const thumbnailProperty = findProperty(
    properties,
    thumbnailPropertyName,
    ["thumbnail", "Thumbnail", "Card Thumbnail", "Preview", "Image"]
  );
  const propertyUrl = normalizeUpstreamImageUrl(
    getPropertyFileUrl(thumbnailProperty)
  );

  if (propertyUrl) {
    return propertyUrl;
  }

  const firstFilesPropertyUrl = normalizeUpstreamImageUrl(
    getFirstFilesPropertyUrl(properties)
  );
  if (firstFilesPropertyUrl) {
    return firstFilesPropertyUrl;
  }

  if (pageResponse.cover?.type === "file") {
    return normalizeUpstreamImageUrl(pageResponse.cover.file.url);
  }

  if (pageResponse.cover?.type === "external") {
    return normalizeUpstreamImageUrl(pageResponse.cover.external.url);
  }

  return null;
}

async function fetchNotionImageSourceUncached(
  normalizedId: string,
  kind?: NotionImageKind
): Promise<string | null> {
  const client = getNotionClient();
  let blockLookupError: unknown;

  if (kind !== "page") {
    try {
      const blockResponse = await withNotionRetry(
        `image block fetch (${normalizedId})`,
        () => client.blocks.retrieve({ block_id: normalizedId })
      );

      if (
        isFullBlock(blockResponse) &&
        blockResponse.object === "block" &&
        blockResponse.type === "image" &&
        blockResponse.image.type === "file"
      ) {
        const imageUrl = normalizeUpstreamImageUrl(blockResponse.image.file.url);
        if (imageUrl || kind === "block") {
          return imageUrl;
        }
      } else if (kind === "block") {
        return null;
      }
    } catch (error) {
      if (kind === "block") {
        console.error("Failed to resolve Notion image block:", {
          blockId: normalizedId,
          blockLookupError: error,
        });
        return null;
      }
      blockLookupError = error;
    }
  }

  try {
    const pageResponse = await withNotionRetry(
      `image page fetch (${normalizedId})`,
      () => client.pages.retrieve({ page_id: normalizedId })
    );

    if (!isFullPage(pageResponse) || pageResponse.object !== "page") {
      return null;
    }

    return resolvePageHostedImageUrl(pageResponse);
  } catch (error) {
    if (blockLookupError) {
      console.error("Failed to resolve Notion image block or page:", {
        blockId: normalizedId,
        blockLookupError,
        pageLookupError: error,
      });
    } else {
      console.error("Failed to resolve Notion image page:", {
        blockId: normalizedId,
        pageLookupError: error,
      });
    }
    return null;
  }
}

export async function resolveNotionImageSource(
  rawId: string,
  kind?: NotionImageKind,
  options?: { bypassCache?: boolean }
): Promise<string | null> {
  const normalizedId = normalizePageId(rawId);
  const dedupeKey = `${normalizedId}:${kind ?? "auto"}:${options?.bypassCache ? "fresh" : "cached"}`;
  const existingPromise = notionImageUrlRefreshPromises.get(dedupeKey);
  if (existingPromise) {
    return existingPromise;
  }

  const run = async (): Promise<string | null> => {
    const resolveFresh = async (): Promise<string | null> => {
      const resolved = await fetchNotionImageSourceUncached(normalizedId, kind);
      if (resolved) {
        rememberNotionImageUrl(normalizedId, resolved);
      }
      return resolved;
    };

    if (options?.bypassCache) {
      return resolveFresh();
    }

    const remembered = getRememberedNotionImageUrl(normalizedId);
    if (remembered) {
      return remembered;
    }

    const persistentUrl = await unstable_cache(
      resolveFresh,
      ["notion-image-source", normalizedId, kind ?? "auto"],
      {
        revalidate: NOTION_IMAGE_URL_CACHE_TTL_SECONDS,
        tags: [NOTION_PAGES_TAG],
      }
    )();

    if (persistentUrl) {
      rememberNotionImageUrl(normalizedId, persistentUrl);
    }

    return persistentUrl;
  };

  const promise = run().finally(() => {
    notionImageUrlRefreshPromises.delete(dedupeKey);
  });

  notionImageUrlRefreshPromises.set(dedupeKey, promise);
  return promise;
}
