import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PiketKu — Jadwal piket jadi lebih rapi",
  description: "Atur jadwal, bagi tugas, dan cek piket bersama dengan mudah.",
  icons: {
    icon: [{ url: "/piketku-icon.png", type: "image/png", sizes: "256x256" }],
    shortcut: "/piketku-icon.png",
    apple: "/piketku-icon.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body suppressHydrationWarning>{children}</body></html>;
}
