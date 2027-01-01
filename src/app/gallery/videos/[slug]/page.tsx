import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/luxury/PageShell";
import { absoluteSiteUrl } from "@/lib/service-page";
import { getGroomingVideo, groomingVideoPath, groomingVideos } from "@/lib/grooming-videos";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return groomingVideos.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const film = getGroomingVideo((await params).slug);
  if (!film) return { robots: { index: false, follow: false } };
  return {
    title: `${film.title} | K9 Atelier Mobile Pet Spa`,
    description: film.description,
    alternates: { canonical: absoluteSiteUrl(groomingVideoPath(film.slug)) },
    openGraph: {
      title: film.title,
      description: film.description,
      url: absoluteSiteUrl(groomingVideoPath(film.slug)),
      images: [absoluteSiteUrl(film.thumbnail)],
    },
    robots: { index: true, follow: true },
  };
}

export default async function GroomingVideoPage({ params }: Props) {
  const film = getGroomingVideo((await params).slug);
  if (!film) notFound();
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: film.title,
    description: film.description,
    thumbnailUrl: [absoluteSiteUrl(film.thumbnail)],
    uploadDate: "2027-01-01T00:00:00-05:00",
    duration: film.duration,
    contentUrl: absoluteSiteUrl(film.file),
    publisher: { "@id": absoluteSiteUrl("/#business") },
  };

  return (
    <PageShell eyebrow="K9 ATELIER · SPA FILMS" title={film.title}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
      <div className="mx-auto max-w-[360px]">
        <video controls playsInline preload="metadata" poster={film.thumbnail} aria-label={film.title} className="aspect-[512/910] w-full rounded-2xl bg-ink" width={512} height={910}>
          <source src={film.file} type="video/mp4" />
          Your browser does not support this video.
        </video>
      </div>
      <div className="mx-auto mt-8 max-w-2xl space-y-4 text-center text-ink">
        <p className="font-body text-base leading-relaxed">{film.details}</p>
        <p className="font-body text-sm">
          Private mobile grooming in Palm Beach Gardens, Jupiter and the surrounding area.{" "}
          <Link href="/service-area" className="underline">Check our service area</Link>.
        </p>
        <div className="flex flex-wrap justify-center gap-5 pt-4">
          <Link href="/gallery#spa-films" className="font-body text-sm text-deep-lavender underline">More Spa Films</Link>
          <Link href={film.serviceHref} className="font-body text-sm text-deep-lavender underline">{film.serviceLabel}</Link>
          <Link href="/book" className="font-body text-sm text-deep-lavender underline">Book Online</Link>
        </div>
      </div>
    </PageShell>
  );
}
