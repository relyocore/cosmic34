import { SignupForm } from "@/components/auth/signup-form";

type SearchParams = { [key: string]: string | string[] | undefined };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : "/";
  return <SignupForm next={next} />;
}
