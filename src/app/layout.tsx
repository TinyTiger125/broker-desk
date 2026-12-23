import { AntdRegistry } from "@ant-design/nextjs-registry";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { AppNav } from "@/components/app-nav";
import { BackToParent } from "@/components/back-to-parent";
import { CalendarLoadingRecovery } from "@/components/calendar-loading-recovery";
import { ScrollMemory } from "@/components/scroll-memory";
import { isClerkAuthEnabled } from "@/lib/auth-mode";
import { t } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { AntDesignProvider } from "@/components/ant-design-provider";
import "antd/dist/reset.css";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    title: t(locale, "app.title"),
    description: t(locale, "app.description"),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const body = (
    <>
      <ScrollMemory />
      <AppNav />
      <main className="app-main w-full px-4 py-5 sm:px-6 sm:py-7 lg:pr-10 lg:pt-24">
        <CalendarLoadingRecovery locale={locale} />
        <BackToParent locale={locale} />
        {children}
      </main>
    </>
  );

  return (
    <html lang={locale} suppressHydrationWarning>
      <body suppressHydrationWarning className="antialiased">
        <AntdRegistry><AntDesignProvider locale={locale}>{isClerkAuthEnabled() ? <ClerkProvider>{body}</ClerkProvider> : body}</AntDesignProvider></AntdRegistry>
      </body>
    </html>
  );
}
