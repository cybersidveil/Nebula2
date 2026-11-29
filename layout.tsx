import "./globals.css";
import "./features.css";

export const metadata = {
  title: "Nebula",
  description: "Liquid glass chat for your crew",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport = { themeColor: "#07060f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
