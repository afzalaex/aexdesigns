import {
  forgetNotionImageUrl,
  normalizePageId,
  normalizeUpstreamImageUrl,
  resolveNotionImageSource,
  type NotionImageKind,
} from "@/lib/notion";

type Params = {
  blockId: string;
};

const UUID_PATTERN =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function parseKind(raw: string | null): NotionImageKind | undefined {
  if (raw === "page" || raw === "block") {
    return raw;
  }
  return undefined;
}

async function fetchUpstreamImage(imageUrl: string): Promise<Response | null> {
  try {
    const upstream = await fetch(imageUrl, {
      headers: { "user-agent": "aex-site-notion-image-proxy/1.0" },
    });

    if (!upstream.ok || !upstream.body) {
      return null;
    }

    return upstream;
  } catch (error) {
    console.error("Failed to fetch Notion image file:", error);
    return null;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<Params> }
) {
  const { blockId: rawBlockId } = await context.params;

  let decodedBlockId: string;
  try {
    decodedBlockId = decodeURIComponent(rawBlockId);
  } catch {
    return new Response("Invalid block id", { status: 400 });
  }

  const blockId = normalizePageId(decodedBlockId);
  if (!blockId || !UUID_PATTERN.test(blockId)) {
    return new Response("Invalid block id", { status: 400 });
  }

  const requestUrl = new URL(request.url);
  const kind = parseKind(requestUrl.searchParams.get("kind"));
  const hintedSourceUrl = normalizeUpstreamImageUrl(
    requestUrl.searchParams.get("source")
  );

  let upstream = hintedSourceUrl
    ? await fetchUpstreamImage(hintedSourceUrl)
    : null;

  if (!upstream) {
    let imageUrl: string | null = null;

    try {
      imageUrl = await resolveNotionImageSource(blockId, kind);
    } catch (error) {
      console.error("Failed to create Notion image proxy client:", error);
      return new Response("Failed to resolve image source", { status: 502 });
    }

    if (!imageUrl) {
      return new Response("Failed to resolve image source", { status: 404 });
    }

    upstream = await fetchUpstreamImage(imageUrl);

    if (!upstream) {
      forgetNotionImageUrl(blockId);

      try {
        const freshUrl = await resolveNotionImageSource(blockId, kind, {
          bypassCache: true,
        });
        if (freshUrl && freshUrl !== imageUrl) {
          upstream = await fetchUpstreamImage(freshUrl);
        }
      } catch (error) {
        console.error("Failed to refresh expired Notion image source:", error);
        return new Response("Failed to resolve image source", { status: 502 });
      }
    }
  }

  if (!upstream) {
    return new Response("Image fetch failed", { status: 502 });
  }

  const headers = new Headers();
  const upstreamType = upstream.headers.get("content-type");
  const upstreamLength = upstream.headers.get("content-length");

  if (upstreamType) {
    headers.set("Content-Type", upstreamType);
  }
  if (upstreamLength) {
    headers.set("Content-Length", upstreamLength);
  }

  headers.set(
    "Cache-Control",
    "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'"
  );
  headers.set("X-Image-Proxy", "notion-block");

  return new Response(upstream.body, {
    status: 200,
    headers,
  });
}
