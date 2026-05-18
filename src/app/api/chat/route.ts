import { type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createOpenRouterClient, DEFAULT_MODEL } from "@/lib/ai/openrouter";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ChatBody = {
  conversation_id?: string | null;
  message: string;
};

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const body = (await request.json().catch(() => null)) as ChatBody | null;
  if (!body || typeof body.message !== "string" || !body.message.trim()) {
    return new Response(JSON.stringify({ error: "Message required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // 1. Profile (must be onboarded)
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "full_name, date_of_birth, time_of_birth, place_of_birth, gender, onboarded",
    )
    .eq("id", user.id)
    .maybeSingle();

  if (!profile?.onboarded) {
    return new Response(JSON.stringify({ error: "Profile not onboarded" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  // 2. Resolve / create conversation
  let conversationId = body.conversation_id ?? null;
  if (conversationId) {
    const { data: existing } = await supabase
      .from("conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!existing) {
      conversationId = null;
    }
  }

  if (!conversationId) {
    const initialTitle = body.message.slice(0, 60);
    const { data: created, error } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title: initialTitle })
      .select("id")
      .single();
    if (error || !created) {
      return new Response(JSON.stringify({ error: error?.message ?? "DB error" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
    conversationId = created.id;
  }

  // 3. Save user message
  const { error: insertUserErr } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    user_id: user.id,
    role: "user",
    content: body.message,
  });
  if (insertUserErr) {
    return new Response(JSON.stringify({ error: insertUserErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Touch conversation for ordering
  await supabase
    .from("conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", conversationId);

  // 4. Pull recent history (limit to last 30 messages to keep cost sane)
  const { data: history } = await supabase
    .from("messages")
    .select("role, content")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(60);

  const todayIso = new Date().toISOString().slice(0, 10);
  const systemPrompt = buildSystemPrompt(
    {
      fullName: profile.full_name,
      dateOfBirth: profile.date_of_birth,
      timeOfBirth: profile.time_of_birth,
      placeOfBirth: profile.place_of_birth,
      gender: profile.gender,
    },
    todayIso,
  );

  const messages = [
    { role: "system" as const, content: systemPrompt },
    ...(history ?? []).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
  ];

  // 5. Stream from OpenRouter
  const openai = createOpenRouterClient();

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      // Send conversation id up-front as a JSON line.
      controller.enqueue(
        encoder.encode(
          JSON.stringify({ type: "meta", conversation_id: conversationId }) +
            "\n",
        ),
      );

      let assistantText = "";

      try {
        const completion = await openai.chat.completions.create({
          model: DEFAULT_MODEL,
          stream: true,
          temperature: 0.7,
          messages,
        });

        for await (const chunk of completion) {
          const delta = chunk.choices[0]?.delta?.content ?? "";
          if (delta) {
            assistantText += delta;
            controller.enqueue(
              encoder.encode(
                JSON.stringify({ type: "delta", text: delta }) + "\n",
              ),
            );
          }
        }
      } catch (err) {
        console.error("OpenRouter error", err);
        const message =
          err instanceof Error ? err.message : "Could not reach the AI service";
        controller.enqueue(
          encoder.encode(
            JSON.stringify({ type: "error", error: message }) + "\n",
          ),
        );
        controller.close();
        return;
      }

      // 6. Persist assistant reply
      if (assistantText.trim()) {
        await supabase.from("messages").insert({
          conversation_id: conversationId,
          user_id: user.id,
          role: "assistant",
          content: assistantText,
        });
        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", conversationId);
      }

      controller.enqueue(
        encoder.encode(JSON.stringify({ type: "done" }) + "\n"),
      );
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
