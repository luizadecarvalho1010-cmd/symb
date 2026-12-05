import type { ReactNode } from "react";

export const metadata = { title: "symb", description: "Sua biblioteca pessoal de ideias." };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
