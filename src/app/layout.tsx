import { ClerkProvider } from "@clerk/nextjs";
import { Analytics } from "@vercel/analytics/next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { InstallBanner } from "@/components/install-app";
import { NotLiveBanner, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { authEnabled } from "@/lib/auth-config";
import { buildSiteJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "black",
  },
  keywords: SITE_KEYWORDS,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "transportation",
  alternates: {
    canonical: "/",
    types: {
      "application/vnd.google-earth.kml+xml": "/sightings.kml",
    },
  },
  openGraph: {
    type: "website",
    locale: "en_CA",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  formatDetection: {
    telephone: false,
    address: false,
    email: false,
  },
  other: {
    "geo.region": "CA-AB",
    "geo.placename": "Alberta, Canada",
    "geo.position": "53.9333;-116.5765",
    ICBM: "53.9333, -116.5765",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0f172a" },
    { media: "(prefers-color-scheme: dark)", color: "#020617" },
  ],
};

const siteJsonLd = serializeJsonLd(buildSiteJsonLd());

export default function RootLayout({ children }: LayoutProps<"/">) {
  const body = (
    <body className="flex min-h-full flex-col bg-background text-foreground">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd }} />
      <NotLiveBanner />
      <InstallBanner />
      <SiteHeader />
      <div className="flex flex-1 flex-col">{children}</div>
      <SiteFooter />
      <Analytics />
    </body>
  );

  return (
    <html lang="en-CA" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      {authEnabled ? <ClerkProvider>{body}</ClerkProvider> : body}
    </html>
  );
}
