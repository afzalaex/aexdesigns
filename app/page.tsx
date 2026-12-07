import type { Metadata } from "next";
import routeMap from "@/content/route-map.json";
import { getSiteUrl } from "@/lib/notion";
import { HomepageLayout, type HomepageLinks } from "@/components/HomepageLayout";

export const revalidate = 3600;

const internalLinkCandidates = {
  designArt: ["/da", "/design-art", "/designart", "/onchain"],
  assetsTools: ["/ta", "/assets"],
  archive: ["/archive"],
} as const;

const externalLinkFallbacks = {
  newsletter: "https://letter.aex.design/",
  x: "https://x.com/aexdesigns",
  ig: "https://instagram.com/aex_designs",
  gh: "https://github.com/afzalaex",
} as const;

type InternalHomepageLinkKey = keyof typeof internalLinkCandidates;
type StaticRouteEntry = { slug?: unknown };
const routeSlugs = new Set(
  (Array.isArray(routeMap) ? (routeMap as StaticRouteEntry[]) : [])
    .map((entry) => (typeof entry?.slug === "string" ? entry.slug.trim() : ""))
    .filter((slug) => slug.length > 0)
);

function resolveInternalLink(key: InternalHomepageLinkKey): string {
  const candidates = internalLinkCandidates[key];

  for (const candidate of candidates) {
    if (routeSlugs.has(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

const homepageLinks: HomepageLinks = {
  designArt: resolveInternalLink("designArt"),
  assetsTools: resolveInternalLink("assetsTools"),
  archive: resolveInternalLink("archive"),
  newsletter: externalLinkFallbacks.newsletter,
  x: externalLinkFallbacks.x,
  ig: externalLinkFallbacks.ig,
  gh: externalLinkFallbacks.gh,
};

export function generateMetadata(): Metadata {
  const url = new URL("/", getSiteUrl()).toString();

  return {
    title: "Aex Designs",
    description: "Intangible internet things by Afzal",
    alternates: { canonical: url },
    openGraph: {
      title: "Aex Designs",
      description: "Intangible internet things by Afzal",
      url,
      images: [
        {
          url: "/icon-512.png",
          width: 512,
          height: 512,
          alt: "Aex Designs",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "Aex Designs",
      description: "Intangible internet things by Afzal",
      images: ["/icon-512.png"],
    },
  };
}

export default function HomePage() {
  return (
    <>
      <div className="site-top-actions">
        <div className="site-top-actions__meta">
          <span className="site-top-stat">Aex Designs</span>
          <span className="site-top-actions__release">Since 2019</span>
        </div>
      </div>
      <HomepageLayout links={homepageLinks} />
    </>
  );
}
