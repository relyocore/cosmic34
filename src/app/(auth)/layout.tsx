import Link from "next/link";
import { Sparkles } from "lucide-react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-svh w-full overflow-hidden">
      {/* Decorative background */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-40 -left-40 size-[36rem] rounded-full bg-[radial-gradient(closest-side,oklch(0.92_0.08_70/0.6),transparent)]" />
        <div className="absolute -bottom-40 -right-40 size-[40rem] rounded-full bg-[radial-gradient(closest-side,oklch(0.95_0.05_30/0.55),transparent)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent,oklch(0.99_0.005_80))]" />
      </div>

      <header className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <Link href="/" className="flex items-center gap-2 group">
          <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <Sparkles className="size-4" />
          </span>
          <span className="font-heading text-xl tracking-tight text-foreground">
            Vaidik
          </span>
        </Link>
        <p className="hidden text-sm text-muted-foreground sm:block">
          AI Pandit · Vedic Astrology
        </p>
      </header>

      <main className="flex min-h-svh items-center justify-center px-4 py-24">
        {children}
      </main>
    </div>
  );
}
