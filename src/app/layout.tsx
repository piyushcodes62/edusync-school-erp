import type { Metadata } from "next";
import { Roboto_Condensed } from "next/font/google";
import { ConvexClientProvider } from "@/components/providers/ConvexClientProvider";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import "./globals.css";

const robotoCondensed = Roboto_Condensed({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  let schoolName = getEnv().SCHOOL_NAME;
  try {
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      const settings = await prisma.schoolSettings.findUnique({
        where: { id: "default" },
        select: { schoolName: true },
      });
      if (settings?.schoolName) {
        schoolName = settings.schoolName;
      }
    }
  } catch {
    // Fallback to env.SCHOOL_NAME if DB is unavailable at metadata time
  }

  return {
    title: {
      default: `${schoolName} — EduSync School ERP`,
      template: `%s | ${schoolName}`,
    },
    description:
      "Modern, security-hardened School Management System with online admissions, UPI fee collection, WhatsApp parent alerts, and role-based academic portals.",
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={robotoCondensed.className}>
      <body className="min-h-screen flex flex-col bg-white text-slate-900 antialiased">
        <ConvexClientProvider>{children}</ConvexClientProvider>
      </body>
    </html>
  );
}
