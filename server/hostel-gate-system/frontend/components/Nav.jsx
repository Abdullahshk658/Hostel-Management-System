"use client";
/**
 * components/Nav.jsx
 * ──────────────────────────────────────────────────────────────────────────────
 * Top navigation bar shared by every page.
 * Add this to app/layout.tsx (see APPLY_FIXES.md step 11).
 * ──────────────────────────────────────────────────────────────────────────────
 */

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_LINKS = [
  { href: "/",           label: "Dashboard",  icon: "🏠" },
  { href: "/students",   label: "Students",   icon: "🎓" },
  { href: "/rooms",      label: "Rooms",      icon: "🏨" },
  { href: "/attendance", label: "Attendance", icon: "📋" },
];

export default function Nav() {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-50 bg-slate-900 border-b border-slate-700 shadow-lg">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14">
          {/* Brand */}
          <Link
            href="/"
            className="flex items-center gap-2 text-white font-bold text-lg tracking-tight"
          >
            <span className="text-2xl">🏫</span>
            <span className="hidden sm:inline">Hostel Manager</span>
          </Link>

          {/* Links */}
          <div className="flex items-center gap-1">
            {NAV_LINKS.map(({ href, label, icon }) => {
              const active =
                href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={[
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors",
                    active
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:bg-slate-700 hover:text-white",
                  ].join(" ")}
                >
                  <span className="text-base">{icon}</span>
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
