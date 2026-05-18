import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ChatShell } from "@/components/chat/chat-shell";

export const dynamic = "force-dynamic";

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/c/${id}`);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile?.onboarded) {
    redirect("/onboarding");
  }

  const { data: conversation } = await supabase
    .from("conversations")
    .select("id, title, created_at, updated_at")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!conversation) {
    notFound();
  }

  const [{ data: conversations }, { data: messages }] = await Promise.all([
    supabase
      .from("conversations")
      .select("id, title, created_at, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(100),
    supabase
      .from("messages")
      .select("id, role, content, attachments, created_at")
      .eq("conversation_id", id)
      .order("created_at", { ascending: true }),
  ]);

  return (
    <ChatShell
      user={{
        id: user.id,
        email: user.email ?? "",
        avatarUrl:
          (user.user_metadata?.avatar_url as string | undefined) ?? null,
      }}
      profile={{
        full_name: profile.full_name,
        date_of_birth: profile.date_of_birth,
        time_of_birth: profile.time_of_birth,
        place_of_birth: profile.place_of_birth,
      }}
      initialConversations={conversations ?? []}
      activeConversationId={conversation.id}
      initialMessages={(messages ?? []).map((m) => ({
        id: m.id,
        role: m.role as "user" | "assistant" | "system",
        content: m.content,
        attachments: Array.isArray(m.attachments) ? m.attachments : [],
      }))}
    />
  );
}
