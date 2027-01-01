import type { Metadata } from "next";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import { GoogleTagManager } from "@next/third-parties/google";
import { SiteShell } from "@/components/SiteShell";
import { BookingAttributionCapture } from "@/components/BookingAttributionCapture";
import { LocalBusinessJsonLd } from "@/components/seo/LocalBusinessJsonLd";
import { bodyFont, displayFont } from "@/lib/fonts";
import { GOOGLE_ADS_ID } from "@/lib/google-ads";
import { getBrandSearchName } from "@/lib/business";
import { getSiteChrome } from "@/lib/site-chrome";
import "./globals.css";

/** Container only. Existing Google Ads gtag and conversion events stay as they are. */
const GTM_CONTAINER_ID = "GTM-WKRPGPRZ";

const siteTitle =
  "K9 Atelier Mobile Pet Spa | Best in Show Grooming — Jupiter, Palm Beach Gardens, West Palm Beach";
const siteDescription =
  "Cage-free Private Mobile Pet Spa for dogs up to 45 lbs, led by a Best in Show-honored groomer. Serving Jupiter, Palm Beach Gardens & West Palm Beach.";
const siteName = getBrandSearchName();

export const metadata: Metadata = {
  metadataBase: new URL("https://k9atelier.com"),
  title: siteTitle,
  description: siteDescription,
  manifest: "/site.webmanifest",
  verification: {
    other: { "msvalidate.01": "D43EB45ECEB5C06868944AB15FB80ACC" },
  },
  icons: {
    icon: [
      {
        url: "/android-chrome-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    siteName,
    title: siteTitle,
    description: siteDescription,
  },
  twitter: {
    title: siteTitle,
    description: siteDescription,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${displayFont.variable} ${bodyFont.variable}`}>
      <body className="min-h-screen antialiased font-body">
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${GTM_CONTAINER_ID}`}
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
        <GoogleTagManager gtmId={GTM_CONTAINER_ID} />
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`}
          strategy="afterInteractive"
        />
        <Script id="google-ads-gtag" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GOOGLE_ADS_ID}');
          `}
        </Script>
        <BookingAttributionCapture />
        <LocalBusinessJsonLd />
        <SiteShell chrome={getSiteChrome()}>{children}</SiteShell>
        <Analytics />
      </body>
    </html>
  );
}
