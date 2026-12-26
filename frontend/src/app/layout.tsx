import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Krickbuzz Live",
  description: "Live cricket, predictions and fan chat.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
