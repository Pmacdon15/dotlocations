import type { Metadata, Viewport } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { InstallBanner } from "@/components/install-app";
import { NotLiveBanner, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { authEnabled } from "@/lib/auth-config";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Alberta DOT Locations", template: "%s · Alberta DOT Locations" },
  description:
    "Live map of DOT / CVSE check locations reported across Alberta. Anyone can report, anonymously.",
  metadataBase: new URL("https://dotlocations.patmac.ca"),
  applicationName: "DOT Locations",
  appleWebApp: { capable: true, title: "DOT Locations", statusBarStyle: "black" },
};

export const viewport: Viewport = { themeColor: "#0f172a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  const body = (
    <body className="flex min-h-full flex-col bg-background text-foreground">
      <NotLiveBanner />
      <InstallBanner />
      <SiteHeader />
      <div className="flex flex-1 flex-col">{children}</div>
      <SiteFooter />
    </body>
  );

  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      {authEnabled ? <ClerkProvider>{body}</ClerkProvider> : body}
    </html>
  );
}
