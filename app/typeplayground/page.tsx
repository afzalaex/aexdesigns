import type { Metadata } from "next";
import { TypePlayground } from "@/components/TypePlayground";
import { PLAYGROUND_FONTS } from "@/lib/fonts";
import { getSiteUrl } from "@/lib/notion";

export async function generateMetadata(): Promise<Metadata> {
  const url = new URL("/typeplayground", getSiteUrl()).toString();
  const description = "Explore the Type";

  return {
    title: "Type Playground",
    description,
    alternates: { canonical: url },
    openGraph: {
      title: "Type Playground",
      description,
      url,
      images: [
        {
          url: "/icon-512.png",
          width: 512,
          height: 512,
          alt: "Type Playground",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "Type Playground",
      description,
      images: ["/icon-512.png"],
    },
  };
}

export default function TypePlaygroundPage() {
  return (
    <main id="page-typeplayground" className="site-content page__typeplayground">
      <section className="type-playground notion-root max-width">
        <h1 className="notion-heading notion-semantic-string type-playground__title">
          Explore the Type
        </h1>
        <TypePlayground fonts={PLAYGROUND_FONTS} />
      </section>
    </main>
  );
}
