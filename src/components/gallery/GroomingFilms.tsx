import React from "react";
import Link from "next/link";
import Image from "next/image";
import { groomingVideoPath, groomingVideos } from "@/lib/grooming-videos";

export function GroomingFilms() {
  return (
    <section id="spa-films" aria-labelledby="spa-films-heading" className="mt-16 border-t border-gray-line/80 pt-14 md:mt-20 md:pt-16">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <p className="font-body text-xs font-medium uppercase tracking-[0.22em] text-deep-lavender">Behind the Groom</p>
        <h2 id="spa-films-heading" className="font-display mt-4 text-3xl text-ink md:text-4xl">Spa Films</h2>
        <p className="font-body mt-4 leading-relaxed text-ink">Little moments from real appointments, filmed and edited by Penny. See what private, one-on-one mobile grooming feels like.</p>
      </div>
      <ul className="mx-auto grid max-w-5xl list-none gap-8 p-0 sm:grid-cols-3 md:gap-10">
        {groomingVideos.map((film) => (
          <li key={film.slug} className="mx-auto w-full max-w-[18rem]">
            <Link href={groomingVideoPath(film.slug)} aria-label={`Watch ${film.title}`} className="group relative block overflow-hidden rounded-2xl border border-gray-line/70 bg-ivory focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-champagne">
              <Image src={film.thumbnail} alt={film.alt} width={512} height={910} sizes="(max-width: 639px) 288px, (max-width: 1024px) 30vw, 288px" loading="lazy" className="aspect-[9/16] h-auto w-full object-cover" />
              <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-14 items-center justify-center rounded-full bg-ivory/90 pl-1 text-2xl text-deep-lavender shadow-sm transition group-hover:bg-white">▶</span>
              </span>
              <span className="absolute bottom-3 right-3 rounded-full bg-ink/80 px-3 py-1 text-xs text-white">{film.seconds}s</span>
            </Link>
            <h3 className="font-display mt-4 text-xl text-ink"><Link href={groomingVideoPath(film.slug)}>{film.title}</Link></h3>
            <p className="font-body mt-2 text-sm leading-relaxed text-ink">{film.description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
