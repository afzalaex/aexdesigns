import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { SitePage } from "@/components/SitePage";
import routeMap from "@/content/route-map.json";
import { getPageBySlug, getSiteUrl, slugFromSegments } from "@/lib/notion";

export const revalidate = 3600;

type Params = {
  slug?: string[];
};

type PageProps = {
  params: Promise<Params>;
};

type RouteMapEntry = {
  slug?: string;
  pageId?: string;
};

const staticRouteSlugs = new Set(["/typeplayground", "/type-playground"]);
const hiddenRouteSlugPattern = /-type-tester$/i;

type PageMetadataOverride = {
  title: string;
  description?: string;
  fallbackDescription?: string;
};

const pageMetadataBySlug: Record<string, PageMetadataOverride> = {
  "/ta": {
    title: "Tools/Assets",
    fallbackDescription: "Tools and digital assets for the internet",
  },
  "/assets": {
    title: "Tools/Assets",
    fallbackDescription: "Tools and digital assets for the internet",
  },
  "/da": {
    title: "Design/Art",
    description: "Explore my design and art related projects",
  },
  "/archive": {
    title: "Archive",
    description: "Writings on design/art, internet, philosophy & more",
  },
  "/about": {
    title: "About",
    description:
      "I'm Afzal, an internet artist/designer/craftsman. Aex Designs is my digital playground/archive/canvas, where I share experiments, wip, releases, writings, and more.",
  },
  "/every-days": {
    title: "e/very days",
    description:
      "A daily art practice. Primarily generative art rooted in abstraction. The name is an ode to e/acc.",
  },
  "/pixcapes": {
    title: "Pixcapes",
    description: "Scapes from the pixel world, generated via p5js.",
  },
  "/emopepen": {
    title: "Emopepen",
    description: "Opepen X Emoji remix",
  },
  "/remix": {
    title: "Derivatives/Remixes",
    description: "Artworks that are derived/remixed from other artworks",
  },
  "/aexthetics": {
    title: "Aexthetics",
    description: "“Philosophical” art",
  },
  "/cc": {
    title: "Commission/Collab Works",
    description: "Commissions & collaborations archive",
  },
  "/p5nels": {
    title: "P5NELS",
    description: "50 free abstract mobile wallpapers",
  },
  "/typecheck": {
    title: "TypeCheck",
    description: "A font NFT derivative of the Checks art",
  },
  "/dsp2": {
    title: "Design Asset Pack #2",
    description: "20 abstract kinetic patterns",
  },
  "/nounty": {
    title: "Nounty",
    description: "First ever ready to use Nounish themed font",
  },
  "/aexpective": {
    title: "AEXPECTIVE",
    description: "Geometric font with some perspective",
  },
  "/aextract": {
    title: "Aextract",
    description: "A bold, geometric and modular font",
  },
  "/aextract36": {
    title: "AEXTRACT 36",
    description: "Free modular geometric font",
  },
  "/dsp1": {
    title: "Design Asset Pack #1",
    description: "20 free abstract marks for your next creative project",
  },
  "/archive/2025": {
    title: "2025 - A Good Run",
    description: "Another year of trying to make it as an artist",
  },
  "/archive/imadearteveryday": {
    title: "I made art every day for a year",
    description: "I made art every day for a year, what changed?",
  },
  "/archive/wtfisanartcourse": {
    title: "WTF is an Art Course?",
    description: "True artists don't go to art schools.",
  },
  "/archive/everydays": {
    title: "e/very days",
    description: "e/acc can change the world, e/very days can change your creative life",
  },
  "/archive/stealtheiraudience": {
    title: "Steal Their Audience",
    description: "One way to build an audience is to steal from those who have one",
  },
  "/archive/output": {
    title: "Output > Input",
    description:
      "In creative domains, all that matters is what you create(Output), not how much time you took or what tools you used(Input)",
  },
  "/archive/ageofjudgement": {
    title: "Age of Judgement",
    description: "AI age, the age of judgement, direction, and taste",
  },
  "/archive/pfp": {
    title: "PFP: Proliferation Prime",
    description:
      "PFP Projects, not about Profile Picture Projects but about Proliferation Prime Projects",
  },
  "/archive/curatoreconomy": {
    title: "Curator Economy",
    description:
      "In an era where there's a digital abundance of everything on the internet, curation becomes as rewarding as creation",
  },
  "/archive/nft": {
    title: "NFT: Not For Trade",
    description: "NFT might die as a trade but will live as a tech",
  },
  "/archive/influencer": {
    title: "Influencer",
    description: "Influencers sell influence. Creators sell creations",
  },
  "/archive/innovation": {
    title: "Innovation",
    description:
      "Original craft is a remix of inspiration. Innovative craft is a remix of intuition and inspiration",
  },
  "/archive/constraints": {
    title: "Constraints",
    description: "Creativity goes hand in hand with constraints, not freedom",
  },
  "/archive/way": {
    title: "Way",
    description:
      "You need to find and go your own way, following a prescribed way might never lead to your destination",
  },
  "/archive/repetition": {
    title: "Repetition",
    description: "Repetition wields the strongest influence over the human mind",
  },
  "/archive/craft": {
    title: "Craft - Commercial vs Contributory",
    description: "Commercial craft makes money. Contributory craft makes impact",
  },
  "/archive/identity": {
    title: "Identity",
    description: "Your unique identity lies at the intersection of your passions",
  },
  "/archive/community": {
    title: "Community",
    description: "Community is where everyone is an artist and audience at the same time",
  },
  "/archive/excellence": {
    title: "Excellence - Technical vs Creative",
    description: "Technical excellence executes. Creative excellence experiments",
  },
  "/archive/ip": {
    title: "IP - Prohibit vs Proliferate",
    description: "Copyright allows prohibition, CC0 allows proliferation",
  },
  "/archive/value": {
    title: "Value - Craftsman vs Businessman",
    description:
      "Creating value isn't enough. You also need to capture some of the value you create — Peter Thiel",
  },
  "/archive/growth": {
    title: "Growth - Random vs Compound",
    description:
      "What people call success is sometimes randomness and often times a compound of failures",
  },
  "/archive/p-o-p": {
    title: "POP",
    description: "Portfolio of products > Portfolio of clients",
  },
};

function readRouteMapSlugs(): string[] {
  const entries = (Array.isArray(routeMap) ? routeMap : []) as RouteMapEntry[];

  return entries
    .filter(
      (entry) =>
        typeof entry.slug === "string" &&
        typeof entry.pageId === "string" &&
        entry.pageId.trim().length > 0
    )
    .map((entry) => entry.slug as string);
}

function toStaticParams(slugs: string[]): Params[] {
  const filteredSlugs = slugs
    .map((slug) => slug.trim())
    .filter((slug) => slug.length > 0)
    .filter((slug) => slug !== "/")
    .filter((slug) => !staticRouteSlugs.has(slug))
    .filter((slug) => !hiddenRouteSlugPattern.test(slug));

  const uniqueSlugs = Array.from(new Set(filteredSlugs));

  return uniqueSlugs.map((slug) => ({
    slug: slug.replace(/^\//, "").split("/").filter(Boolean),
  }));
}

const getCachedPage = cache(async (slug: string) => getPageBySlug(slug));

export function generateStaticParams(): Params[] {
  return toStaticParams(readRouteMapSlugs());
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const resolvedParams = await params;
  const slug = slugFromSegments(resolvedParams.slug);
  const page = await getCachedPage(slug);

  if (!page) {
    return {};
  }

  const url = new URL(page.slug, getSiteUrl()).toString();
  const override = pageMetadataBySlug[slug];
  const notionDescription = page.description?.trim();
  const pageTitle = override?.title ?? page.title;
  const pageDescription =
    override?.description ??
    (notionDescription || override?.fallbackDescription || "Intangible internet things by Afzal");

  return {
    title: pageTitle,
    description: pageDescription,
    alternates: { canonical: url },
    openGraph: {
      title: pageTitle,
      description: pageDescription,
      url,
      images: [
        {
          url: "/icon-512.png",
          width: 512,
          height: 512,
          alt: pageTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description: pageDescription,
      images: ["/icon-512.png"],
    },
  };
}

export default async function CatchAllPage({ params }: PageProps) {
  const resolvedParams = await params;
  const slug = slugFromSegments(resolvedParams.slug);
  const page = await getCachedPage(slug);

  if (!page) {
    notFound();
  }

  return <SitePage page={page} />;
}
