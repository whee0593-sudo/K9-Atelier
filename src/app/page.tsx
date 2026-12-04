import type { Metadata } from "next";
import { HomePageContent } from "@/components/home/HomePageContent";
import { viewerCanViewServicePrices } from "@/lib/pricing-access";
import { getGroomedDogCount } from "@/lib/server/groomed-dog-count";
import {
  HOME_PAGE_CANONICAL,
  HOME_PAGE_DESCRIPTION,
  HOME_PAGE_TITLE,
} from "@/lib/home-seo";

// Read the completed-service total through the previous business day on each homepage request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: HOME_PAGE_TITLE,
  description: HOME_PAGE_DESCRIPTION,
  openGraph: {
    title: HOME_PAGE_TITLE,
    description: HOME_PAGE_DESCRIPTION,
  },
  twitter: {
    title: HOME_PAGE_TITLE,
    description: HOME_PAGE_DESCRIPTION,
  },
};

export default async function HomePage() {
  const [showPrices, groomedDogCount] = await Promise.all([
    viewerCanViewServicePrices(),
    getGroomedDogCount(),
  ]);
  return (
    <>
      {/* Next resolves a root URL to the origin and drops the trailing slash. */}
      <link rel="canonical" href={HOME_PAGE_CANONICAL} />
      <meta property="og:url" content={HOME_PAGE_CANONICAL} />
      <HomePageContent showPrices={showPrices} groomedDogCount={groomedDogCount} />
    </>
  );
}
