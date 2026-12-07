import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  FONT_CATALOG,
  PLAYGROUND_FONTS,
  getDefaultTesterConfigForSlug,
  getTesterConfigByAlias,
  getTesterConfigByPath,
} from "../lib/fonts";
import {
  resolveNotionImageFallbackSrc,
  resolveNotionImagePrimarySrc,
} from "../lib/notion-images";
import type { NotionBlock } from "../lib/notion";
import {
  compactPageId,
  isHiddenRouteSlug,
  joinRichText,
  normalizeSlug,
  slugFromTitle,
} from "../lib/notion-utils";

const ROOT_DIR = process.cwd();

test("notion-utils normalizes slugs, page IDs, titles, and rich text", () => {
  assert.equal(normalizeSlug("https://aex.design/ta/?ref=1#top"), "/ta");
  assert.equal(normalizeSlug("///about/"), "/about");
  assert.equal(normalizeSlug("/"), "/");
  assert.equal(normalizeSlug(""), "/");

  assert.equal(
    compactPageId("B46DDE27-BBD9-4440-AC8B-98893E12707C"),
    "b46dde27bbd94440ac8b98893e12707c"
  );
  assert.equal(slugFromTitle("Tools & Assets!"), "/tools-assets");
  assert.equal(joinRichText(undefined), "");
  assert.equal(
    joinRichText([{ plain_text: "Aex " }, { plain_text: "Designs" }]),
    "Aex Designs"
  );
  assert.equal(isHiddenRouteSlug("/typecheck-type-tester"), true);
  assert.equal(isHiddenRouteSlug("/TypeCheck-TYPE-TESTER"), true);
  assert.equal(isHiddenRouteSlug("/typeplayground"), false);
});

test("font catalog lookups and public font assets stay in sync", () => {
  assert.ok(FONT_CATALOG.length > 0);
  assert.equal(PLAYGROUND_FONTS.length, FONT_CATALOG.length);

  for (const font of FONT_CATALOG) {
    assert.ok(font.fontWoff2.startsWith("/fonts/"));
    const fontPath = path.join(ROOT_DIR, "public", font.fontWoff2.slice(1));
    assert.equal(
      fs.existsSync(fontPath),
      true,
      `Missing font asset on disk: ${font.fontWoff2}`
    );
    assert.equal(getTesterConfigByPath(font.testerPath)?.fontFamily, font.fontFamily);
    assert.equal(getTesterConfigByAlias(font.id)?.fontFamily, font.fontFamily);
    assert.equal(
      getDefaultTesterConfigForSlug(font.pageSlug)?.fontFamily,
      font.fontFamily
    );
  }

  assert.equal(getTesterConfigByAlias(""), null);
  assert.equal(getTesterConfigByPath("/missing-tester"), null);
});

test("notion image resolution avoids embedding expiring Notion S3 URLs", () => {
  const blockId = "104a10b7-1d7b-4a86-9af2-06d252bc0413";
  const hostedBlock = {
    id: blockId,
    type: "image",
    image: {
      type: "file",
      file: { url: "https://prod-files-secure.s3.us-west-2.amazonaws.com/signed" },
      caption: [],
    },
  } as unknown as NotionBlock;

  const externalBlock = {
    id: blockId,
    type: "image",
    image: {
      type: "external",
      external: { url: "https://cdn.example.com/image.png" },
      caption: [],
    },
  } as unknown as NotionBlock;

  const paragraphBlock = {
    id: blockId,
    type: "paragraph",
    paragraph: { rich_text: [] },
  } as unknown as NotionBlock;

  const proxyUrl = resolveNotionImagePrimarySrc(hostedBlock);
  assert.equal(proxyUrl, `/api/notion-image/${blockId}?kind=block`);
  assert.equal(proxyUrl?.includes("amazonaws.com"), false);
  assert.equal(
    resolveNotionImagePrimarySrc(externalBlock),
    "https://cdn.example.com/image.png"
  );
  assert.equal(resolveNotionImagePrimarySrc(paragraphBlock), null);
  assert.equal(resolveNotionImageFallbackSrc(hostedBlock), undefined);
});

test("route-map.json has valid unique routes and excludes removed pages", () => {
  const raw = fs.readFileSync(
    path.join(ROOT_DIR, "content", "route-map.json"),
    "utf8"
  );
  const entries = JSON.parse(raw) as Array<{ slug: string; pageId: string }>;

  assert.ok(Array.isArray(entries) && entries.length > 0);

  const seenSlugs = new Set<string>();
  const forbiddenSlugs = new Set([
    "/8inary",
    "/jspapers",
    "/creator-content-creator",
    "/intuition-inspiration",
    "/restarting-my-design-career",
    "/clients-collabs-archive",
    "/type-playground",
  ]);

  for (const entry of entries) {
    const slug = normalizeSlug(entry.slug);
    assert.equal(seenSlugs.has(slug), false, `Duplicate route slug: ${slug}`);
    seenSlugs.add(slug);

    assert.equal(
      forbiddenSlugs.has(slug),
      false,
      `Removed slug still present in route-map.json: ${slug}`
    );
    assert.equal(
      isHiddenRouteSlug(slug),
      false,
      `Hidden tester slug should not be in route-map.json: ${slug}`
    );
    assert.match(compactPageId(entry.pageId), /^[0-9a-f]{32}$/);
  }

  assert.equal(seenSlugs.has("/"), true);
});
