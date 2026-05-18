"use client";

import {
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { Markdown } from "./markdown";

import type { ChatProfile, ChatUser, Message } from "./types";

const SUGGESTIONS = [
  {
    title: "Read my kundli",
    body: "Mera kundli read karke lagna, rashi aur nakshatra batao.",
  },
  {
    title: "Career guidance",
    body: "Aaj ke transits aur meri current dasha ke hisaab se career par baat karein.",
  },
  {
    title: "Marriage timing",
    body: "Vivah yog kab tak banta dikh raha hai? Saath mein kuch upay batayein.",
  },
  {
    title: "Mangal & Shani check",
    body: "Kya mujhe Manglik dosh ya Shani sade-sati ka prabhav hai?",
  },
];

type Props = {
  user: ChatUser;
  profile: ChatProfile;
  conversationId: string | null;
  initialMessages: Message[];
  onConversationCreated: (id: string) => void;
  onConversationTouched: (id: string) => void;
};

export function ChatPanel({
  user,
  profile,
  conversationId,
  initialMessages,
  onConversationCreated,
  onConversationTouched,
}: Props) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Reset when route changes
  useEffect(() => {
    setMessages(initialMessages);
  }, [conversationId, initialMessages]);

  // Auto-scroll
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const initials = useMemo(() => {
    return (profile.full_name || user.email)
      .split(/\s+/)
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }, [profile.full_name, user.email]);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const tempUserId = `local-user-${Date.now()}`;
      const tempAssistantId = `local-assistant-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        { id: tempUserId, role: "user", content: trimmed },
        { id: tempAssistantId, role: "assistant", content: "", pending: true },
      ]);
      setInput("");
      setSending(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conversationId,
            message: trimmed,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Request failed (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let resolvedConversationId = conversationId;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line) continue;
            try {
              const evt = JSON.parse(line) as
                | { type: "meta"; conversation_id: string }
                | { type: "delta"; text: string }
                | { type: "done" }
                | { type: "error"; error: string };
              if (evt.type === "meta") {
                if (!resolvedConversationId) {
                  resolvedConversationId = evt.conversation_id;
                  onConversationCreated(evt.conversation_id);
                }
              } else if (evt.type === "delta") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempAssistantId
                      ? { ...m, content: m.content + evt.text, pending: true }
                      : m,
                  ),
                );
              } else if (evt.type === "done") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempAssistantId ? { ...m, pending: false } : m,
                  ),
                );
              } else if (evt.type === "error") {
                throw new Error(evt.error);
              }
            } catch (parseErr) {
              if (parseErr instanceof Error) throw parseErr;
            }
          }
        }

        if (resolvedConversationId) {
          onConversationTouched(resolvedConversationId);
          // Sync route if we created a new conversation
          if (!conversationId && resolvedConversationId) {
            router.replace(`/c/${resolvedConversationId}`);
          }
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        const message = err instanceof Error ? err.message : "Something went wrong";
        toast.error(message);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? {
                  ...m,
                  content:
                    m.content ||
                    "Kshama karein, abhi reply nahin aa paya. Thodi der baad puchein.",
                  pending: false,
                }
              : m,
          ),
        );
      } finally {
        setSending(false);
        abortRef.current = null;
      }
    },
    [conversationId, onConversationCreated, onConversationTouched, router, sending],
  );

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  }

  const isEmpty = messages.length === 0;

  return (
    <div className="relative flex h-svh flex-1 flex-col">
      <div
        ref={scrollerRef}
        className="flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-8 pb-44 sm:px-6 lg:px-8">
          {isEmpty ? (
            <Welcome
              firstName={profile.full_name.split(/\s+/)[0] || "Seeker"}
              onPick={(text) => send(text)}
            />
          ) : (
            messages.map((m) => (
              <MessageRow
                key={m.id}
                message={m}
                userInitials={initials}
                userAvatarUrl={user.avatarUrl}
              />
            ))
          )}
        </div>
      </div>

      <Composer
        ref={composerRef}
        value={input}
        onChange={setInput}
        onSubmit={() => send(input)}
        onKeyDown={handleKeyDown}
        sending={sending}
      />
    </div>
  );
}

function Welcome({
  firstName,
  onPick,
}: {
  firstName: string;
  onPick: (text: string) => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-8 pt-12 text-center sm:pt-20">
      <div className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-md shadow-amber-900/10">
        <Sparkles className="size-6" />
      </div>
      <div className="space-y-2">
        <h1 className="font-heading text-3xl tracking-tight sm:text-4xl">
          Namaste, {firstName}
        </h1>
        <p className="max-w-md text-balance text-muted-foreground">
          I am Vaidik, your AI Pandit trained on classical Vedic Jyotish. Share
          a question and I will read the chart for you.
        </p>
      </div>

      <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s.title}
            onClick={() => onPick(s.body)}
            className={cn(
              "group rounded-xl border border-border/70 bg-card/50 p-4 text-left transition",
              "hover:border-primary/40 hover:bg-card hover:shadow-sm",
            )}
          >
            <div className="mb-1 text-sm font-medium text-foreground">
              {s.title}
            </div>
            <div className="text-xs text-muted-foreground line-clamp-2">
              {s.body}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageRow({
  message,
  userInitials,
  userAvatarUrl,
}: {
  message: Message;
  userInitials: string;
  userAvatarUrl: string | null;
}) {
  if (message.role === "system") return null;
  const isUser = message.role === "user";

  return (
    <div className={cn("flex gap-3 sm:gap-4", isUser && "flex-row-reverse")}>
      <Avatar className="size-8 shrink-0">
        {isUser ? (
          <>
            {userAvatarUrl ? (
              <AvatarImage src={userAvatarUrl} alt="You" />
            ) : null}
            <AvatarFallback className="bg-secondary text-secondary-foreground text-xs font-medium">
              {userInitials || "Y"}
            </AvatarFallback>
          </>
        ) : (
          <AvatarFallback className="bg-primary/10 text-primary">
            <Sparkles className="size-4" />
          </AvatarFallback>
        )}
      </Avatar>

      <div className={cn("flex max-w-[85%] flex-col gap-1", isUser && "items-end")}>
        <span className="text-xs font-medium text-muted-foreground">
          {isUser ? "You" : "Vaidik"}
        </span>
        <div
          className={cn(
            "rounded-2xl px-4 py-3 text-[15px] leading-relaxed",
            isUser
              ? "bg-primary text-primary-foreground rounded-tr-sm"
              : "bg-muted/60 text-foreground rounded-tl-sm border border-border/60",
          )}
        >
          {isUser ? (
            <p className="whitespace-pre-wrap">{message.content}</p>
          ) : message.content ? (
            <Markdown content={message.content} />
          ) : (
            <TypingDots />
          )}
          {!isUser && message.pending && message.content ? (
            <span className="ml-1 inline-block size-1.5 animate-pulse rounded-full bg-primary align-middle" />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1 py-1">
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.2s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.1s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
    </div>
  );
}

type ComposerProps = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  sending: boolean;
};

const Composer = ({
  ref,
  value,
  onChange,
  onSubmit,
  onKeyDown,
  sending,
}: ComposerProps & {
  ref?: React.RefObject<HTMLTextAreaElement | null>;
}) => {
  // Auto-grow
  useEffect(() => {
    const el = ref?.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value, ref]);

  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-0 px-4 pb-6 pt-10 sm:px-6 lg:px-8">
      <div className="absolute inset-x-0 bottom-0 -z-10 h-32 bg-gradient-to-t from-background via-background/80 to-transparent" />
      <form
        className="pointer-events-auto mx-auto flex w-full max-w-3xl items-end gap-2 rounded-2xl border border-border bg-card p-2 shadow-lg shadow-amber-900/5 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <Textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Apne kundli ke baare mein kuch puchein..."
          className="min-h-10 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-[15px] shadow-none focus-visible:ring-0"
          disabled={sending}
        />
        <Button
          type="submit"
          size="icon"
          disabled={sending || !value.trim()}
          className="size-10 shrink-0 rounded-xl"
          aria-label="Send"
        >
          {sending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowUp className="size-4" />
          )}
        </Button>
      </form>
      <p className="pointer-events-none mt-2 text-center text-[11px] text-muted-foreground">
        Vaidik can be wrong. For life decisions, also consult a human pandit you trust.
      </p>
    </div>
  );
};

Composer.displayName = "Composer";
