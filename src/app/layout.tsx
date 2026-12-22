import type { Metadata, Viewport } from "next";
import { fonts } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ResearchLens AI", template: "%s · ResearchLens AI" },
  description: "Evidence-grounded multimodal research intelligence and claim verification.",
};

export const viewport: Viewport = { themeColor: "#f8f6f1" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fonts} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
