import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Does AI get your brand right? · AI answer accuracy demo",
  description:
    "Measures how accurately an AI assistant answers location questions for a multi-location brand, traces each wrong answer to its stale source, and shows the fix. Fictional demo brand.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
