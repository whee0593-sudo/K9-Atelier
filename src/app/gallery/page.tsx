import { BookServiceLink } from "@/components/booking/BookServiceLink";
import { GroomingFilms } from "@/components/gallery/GroomingFilms";
import { GalleryWall } from "@/components/gallery/GalleryWall";
import { PageShell } from "@/components/luxury/PageShell";
import { absoluteSiteUrl } from "@/lib/service-page";

export const metadata = {
  alternates: { canonical: absoluteSiteUrl("/gallery") },
  title: "Our Work | K9 Atelier Mobile Pet Spa",
  description:
    "Explore the K9 Atelier grooming photo and video portfolio featuring real mobile spa appointments, signature pet styling, and tailored coat work in Palm Beach County.",
  robots: {
    index: true,
    follow: true,
  },
};

export default function GalleryPage() {
  return (
    <PageShell
      eyebrow="K9 ATELIER · OUR WORK"
      title="Groomed by Penny"
    >
      <GalleryWall />
      <GroomingFilms />
      <div className="mt-10 text-center">
        <BookServiceLink className="inline-flex min-h-12 items-center rounded-sm bg-deep-lavender px-8 text-sm font-medium text-ivory hover:bg-ink">Book Online</BookServiceLink>
      </div>
    </PageShell>
  );
}
