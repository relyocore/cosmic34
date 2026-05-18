import { type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  createOpenRouterClient,
  DEFAULT_MODEL,
  VISION_MODEL,
} from "@/lib/ai/openrouter";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Attachment = {
  url: string;
  type: "image";
  name?: string;
  mime?: string;
  size?: number;
};

type ChatBody = {
  conversation_id?: string | null;
  message: string;
  attachments?: Attachment[];
};

type ChatTurn = {
  role: "user" | "assistant";
  content: string;
  attachments: Attachment[];
};

/**
 * Build an OpenAI-style "messages" array. When a turn has image attachments,
 * we use the multipart content shape that vision models expect:
 *   [{ type: "text", text }, { type: "image_url", image_url: { url } }]
 */
function buildMultimodalMessages(
  systemPrompt: string,
  turns: ChatTurn[],
) {
  type ContentPart =
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } };

  const out: Array<{
    role: "system" | "user" | "assistant";
    content: string | ContentPart[];
  }> = [{ role: "system", content: systemPrompt }];

  for (const t of turns) {
    if (t.role === "assistant" || t.attachments.length === 0) {
      out.push({ role: t.role, content: t.content });
      continue;
    }
    const parts: ContentPart[] = [];
    if (t.content.trim()) parts.push({ type: "text", text: t.content });
    for (const a of t.attachments) {
      if (a.type === "image" && a.url) {
        parts.push({ type: "image_url", image_url: { url: a.url } });
      }
    }
    out.push({ role: "user", content: parts });
  }

  return out;
}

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
  const text = body?.message?.trim() ?? "";
  const attachments: Attachment[] = Array.isArray(body?.attachments)
    ? body!.attachments!.filter(
        (a) => a && a.type === "image" && typeof a.url === "string",
      )
    : [];

  if (!text && attachments.length === 0) {
    return new Response(
      JSON.stringify({ error: "Message or image required" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      },
    );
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
  let conversationId = body?.conversation_id ?? null;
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
    const initialTitle =
      (text || (attachments.length ? "Image consultation" : "")).slice(0, 60) ||
      "New consultation";
    const { data: created, error } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title: initialTitle })
      .select("id")
      .single();
    if (error || !created) {
      return new Response(
        JSON.stringify({ error: error?.message ?? "DB error" }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" },
        },
      );
    }
    conversationId = created.id;
  }

  // 3. Save user message (with attachments)
  const { error: insertUserErr } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    user_id: user.id,
    role: "user",
    content: text,
    attachments,
  });
  if (insertUserErr) {
    return new Response(JSON.stringify({ error: insertUserErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Touch conversation for ordering (also handled by trigger, this is a safety)
  await supabase
    .from("conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", conversationId);

  // 4. Pull recent history (last 60 turns)
  const { data: history } = await supabase
    .from("messages")
    .select("role, content, attachments")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(60);

  const turns: ChatTurn[] = (history ?? []).map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content ?? "",
    attachments: Array.isArray(m.attachments)
      ? (m.attachments as Attachment[]).filter(
          (a) => a && a.type === "image" && typeof a.url === "string",
        )
      : [],
  }));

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

  // Anything in history (or this turn) has an image -> use vision model
  const hasAnyImage = turns.some((t) => t.attachments.length > 0);
  const model = hasAnyImage ? VISION_MODEL : DEFAULT_MODEL;

  const messages = buildMultimodalMessages(systemPrompt, turns);

  // 5. Stream from OpenRouter
  const openai = createOpenRouterClient();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(
        encoder.encode(
          JSON.stringify({ type: "meta", conversation_id: conversationId }) +
            "\n",
        ),
      );

      let assistantText = "";

      try {
        const completion = await openai.chat.completions.create({
          model,
          stream: true,
          temperature: 0.7,
          // The OpenAI SDK types are stricter than what OpenRouter accepts for
          // multipart user messages, so we cast here.
          messages: messages as Parameters<
            typeof openai.chat.completions.create
          >[0]["messages"],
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
          model,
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
