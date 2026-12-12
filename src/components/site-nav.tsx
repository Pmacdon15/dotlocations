"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "Map" },
  { href: "/history", label: "History" },
  { href: "/scales", label: "Scales" },
  { href: "/faq", label: "FAQ" },
] as const;

export function SiteNavLinks() {
  const pathname = usePathname();

  return (
    <>
      {NAV_ITEMS.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className="rounded px-1.5 py-0.5 text-slate-200 underline-offset-4 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white aria-[current=page]:font-semibold aria-[current=page]:text-white aria-[current=page]:underline aria-[current=page]:decoration-red-400 aria-[current=page]:decoration-2"
          >
            {item.label}
          </Link>
        );
      })}
    </>
  );
}
