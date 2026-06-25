/**
 * app/layout.tsx
 * ──────────────────────────────────────────────────────────────────────────────
 * Root layout – adds <Nav /> above every page.
 *
 * CHANGE: imported Nav and placed it above {children}.
 * If your original layout had extra providers (e.g. ThemeProvider, SessionProvider)
 * keep those and just add the two Nav lines shown here.
 * ──────────────────────────────────────────────────────────────────────────────
 */

import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Nav from "@/components/Nav";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Hostel Management System",
  description: "Gate, attendance, rooms and student management",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={`${inter.className} bg-slate-950 text-slate-100 min-h-screen`}>
        {/* ── Navigation bar ── */}
        <Nav />

        {/* ── Page content ── */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
      </body>
    </html>
  );
}
