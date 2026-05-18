import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { OnboardingForm } from "@/components/onboarding/onboarding-form";
import Link from "next/link";
import { Sparkles } from "lucide-react";

type SearchParams = { [key: string]: string | string[] | undefined };

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : "/";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent("/onboarding")}`);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.onboarded) {
    redirect(next);
  }

  const defaultName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    "";

  return (
    <div className="relative min-h-svh w-full overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-40 -left-40 size-[36rem] rounded-full bg-[radial-gradient(closest-side,oklch(0.92_0.08_70/0.6),transparent)]" />
        <div className="absolute -bottom-40 -right-40 size-[40rem] rounded-full bg-[radial-gradient(closest-side,oklch(0.95_0.05_30/0.55),transparent)]" />
      </div>

      <header className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <Sparkles className="size-4" />
          </span>
          <span className="font-heading text-xl tracking-tight text-foreground">
            Vaidik
          </span>
        </Link>
        <p className="hidden text-sm text-muted-foreground sm:block">
          Step 1 of 1 · Birth details
        </p>
      </header>

      <main className="flex min-h-svh items-center justify-center px-4 py-24">
        <OnboardingForm
          next={next}
          defaultValues={{
            full_name: profile?.full_name ?? defaultName,
            date_of_birth: profile?.date_of_birth ?? "",
            time_of_birth: profile?.time_of_birth ?? "",
            place_of_birth: profile?.place_of_birth ?? "",
            gender: profile?.gender ?? "",
          }}
        />
      </main>
    </div>
  );
}
