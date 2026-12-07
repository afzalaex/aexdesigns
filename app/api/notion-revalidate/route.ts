import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import {
  invalidateNotionCache,
  NOTION_PAGES_TAG,
  NOTION_ROUTES_TAG,
  notionPageTag,
} from "@/lib/notion";
import { normalizeSlug } from "@/lib/notion-utils";

type RevalidateBody = {
  slug?: string;
};

function readSecretFromRequest(request: NextRequest): string | null {
  return request.headers.get("x-revalidate-secret");
}

function secretsMatch(provided: string | null, expected: string): boolean {
  if (!provided) {
    return false;
  }

  const providedHash = createHash("sha256").update(provided, "utf8").digest();
  const expectedHash = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(providedHash, expectedHash);
}

export async function POST(request: NextRequest) {
  const expectedSecret = process.env.NOTION_REVALIDATE_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { ok: false, error: "NOTION_REVALIDATE_SECRET is not configured." },
      { status: 500 }
    );
  }

  const requestSecret = readSecretFromRequest(request);
  if (!secretsMatch(requestSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  let slug: string | undefined;
  try {
    const body = (await request.json()) as RevalidateBody;
    if (typeof body.slug === "string" && body.slug.trim().length > 0) {
      slug = normalizeSlug(body.slug);
    }
  } catch {
    // Body is optional.
  }

  invalidateNotionCache(slug);
  revalidateTag(NOTION_ROUTES_TAG);
  if (slug) {
    revalidateTag(notionPageTag(slug));
    revalidatePath(slug);
  } else {
    revalidateTag(NOTION_PAGES_TAG);
    revalidatePath("/", "layout");
  }

  return NextResponse.json({
    ok: true,
    revalidated: true,
    scope: slug ? "slug" : "all",
    slug: slug ?? null,
    at: new Date().toISOString(),
  });
}
