import type { Metadata } from "next";
import "./global.css";

export const metadata: Metadata = {
  title: "Waymark | Walk, drive, or cycle",
  description: "Compare walking, driving, and cycling routes around your city.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
