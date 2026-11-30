import type { MetadataRoute } from "next";

const SITE_ORIGIN = "https://k9atelier.com";

/** Keep sign-in crawlable so crawlers can read its noindex metadata. */
const PRIVATE_PATHS = [
  "/account",
  "/admin",
  "/api",
  "/auth",
  "/confirm-account",
  "/preview",
];

export default function robots(): MetadataRoute.Robots {
  const publicSite = {
    allow: "/",
    disallow: PRIVATE_PATHS,
  };

  return {
    rules: [
      { userAgent: "*", ...publicSite },
      { userAgent: "Googlebot", ...publicSite },
      { userAgent: "OAI-SearchBot", ...publicSite },
    ],
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
    host: SITE_ORIGIN,
  };
}
