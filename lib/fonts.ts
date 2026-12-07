export type TesterConfig = {
  fontFamily: string;
  fontSizePx?: number;
  lineHeight?: number;
  textColor?: string;
};

export type PlaygroundFont = {
  id: string;
  name: string;
  fontFamily: string;
  fontWoff2: string;
  fontSizePx: number;
  lineHeight: number;
  textColor: string;
  licenseLabel: string;
  licenseHref: string;
  glyphCount: number;
  releaseYear: number;
  seeMoreHref: string;
};

type FontDefinition = PlaygroundFont & {
  testerPath: string;
  pageSlug: string;
};

export const FONT_CATALOG: readonly FontDefinition[] = [
  {
    id: "typecheck",
    name: "TypeCheck",
    fontFamily: "TypeCheck",
    fontWoff2: "/fonts/TypeCheck.woff2",
    testerPath: "/typecheck-type-tester",
    pageSlug: "/typecheck",
    fontSizePx: 50,
    lineHeight: 1.12,
    textColor: "#fff",
    licenseLabel: "CC0",
    licenseHref: "https://creativecommons.org/share-your-work/public-domain/cc0/",
    glyphCount: 80,
    releaseYear: 2023,
    seeMoreHref: "https://aex.design/typecheck",
  },
  {
    id: "nounty",
    name: "Nounty",
    fontFamily: "Nounty",
    fontWoff2: "/fonts/Nounty.woff2",
    testerPath: "/nounty-type-tester",
    pageSlug: "/nounty",
    fontSizePx: 50,
    lineHeight: 1.12,
    textColor: "#fff",
    licenseLabel: "CC0",
    licenseHref: "https://creativecommons.org/share-your-work/public-domain/cc0/",
    glyphCount: 89,
    releaseYear: 2023,
    seeMoreHref: "https://aex.design/nounty",
  },
  {
    id: "aexpective",
    name: "AEXPECTIVE",
    fontFamily: "AEXPECTIVE",
    fontWoff2: "/fonts/AEXPECTIVE.woff2",
    testerPath: "/aexpective-type-tester",
    pageSlug: "/aexpective",
    fontSizePx: 50,
    lineHeight: 1.12,
    textColor: "#fff",
    licenseLabel: "CC0",
    licenseHref: "https://creativecommons.org/share-your-work/public-domain/cc0/",
    glyphCount: 42,
    releaseYear: 2022,
    seeMoreHref: "https://aex.design/aexpective",
  },
  {
    id: "aextract",
    name: "Aextract",
    fontFamily: "Aextract",
    fontWoff2: "/fonts/Aextract.woff2",
    testerPath: "/aextract-type-tester",
    pageSlug: "/aextract",
    fontSizePx: 50,
    lineHeight: 1.12,
    textColor: "#fff",
    licenseLabel: "One",
    licenseHref: "https://aex.design/license-one",
    glyphCount: 98,
    releaseYear: 2022,
    seeMoreHref: "https://aex.design/aextract",
  },
  {
    id: "aextract36",
    name: "AEXTRACT36",
    fontFamily: "AEXTRACT36",
    fontWoff2: "/fonts/AEXTRACT36.woff2",
    testerPath: "/aextract36-type-tester",
    pageSlug: "/aextract36",
    fontSizePx: 50,
    lineHeight: 1.12,
    textColor: "#fff",
    licenseLabel: "CC0",
    licenseHref: "https://creativecommons.org/share-your-work/public-domain/cc0/",
    glyphCount: 36,
    releaseYear: 2021,
    seeMoreHref: "https://aex.design/aextract36",
  },
];

const testerByPath = new Map<string, TesterConfig>(
  FONT_CATALOG.map((font) => [font.testerPath, font])
);
const testerById = new Map<string, TesterConfig>(
  FONT_CATALOG.map((font) => [font.id, font])
);
const testerByPageSlug = new Map<string, TesterConfig>(
  FONT_CATALOG.map((font) => [font.pageSlug, font])
);

export const PLAYGROUND_FONTS: PlaygroundFont[] = FONT_CATALOG.map(
  ({ testerPath: _testerPath, pageSlug: _pageSlug, ...font }) => font
);

export function getTesterConfigByPath(pathname: string): TesterConfig | null {
  return testerByPath.get(pathname) ?? null;
}

export function getTesterConfigByAlias(alias: string): TesterConfig | null {
  const normalizedAlias = alias.trim().toLowerCase();
  if (!normalizedAlias) {
    return null;
  }

  return (
    testerById.get(normalizedAlias) ??
    testerByPath.get(
      normalizedAlias.startsWith("/") ? normalizedAlias : `/${normalizedAlias}`
    ) ??
    null
  );
}

export function getDefaultTesterConfigForSlug(
  pageSlug: string
): TesterConfig | null {
  return testerByPageSlug.get(pageSlug) ?? null;
}
