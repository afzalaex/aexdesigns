import type { NotionBlock } from "@/lib/notion";

function buildNotionImageProxyUrl(
  blockId: string,
  kind: "block" | "page" = "block"
): string {
  return `/api/notion-image/${encodeURIComponent(blockId)}?kind=${kind}`;
}

export function resolveNotionImagePrimarySrc(block: NotionBlock): string | null {
  if (block.type !== "image") {
    return null;
  }

  if (block.image.type === "external") {
    return block.image.external.url;
  }

  return buildNotionImageProxyUrl(block.id, "block");
}

export function resolveNotionImageFallbackSrc(
  _block: NotionBlock
): string | undefined {
  return undefined;
}
