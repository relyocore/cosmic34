"use client";

import {
  ChangeEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  ImageIcon,
  Loader2,
  Paperclip,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { Markdown } from "./markdown";

import type { Attachment, ChatProfile, ChatUser, Message } from "./types";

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

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

type LocalAttachment = Attachment & {
  /** Local-only id for de-duping pending uploads */
  localId: string;
  /** Pending while uploading */
  uploading?: boolean;
  /** Object URL while uploading; replaced by Supabase public url after */
  previewUrl?: string;
};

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
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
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

  const supabase = useMemo(() => createClient(), []);

  const uploadImage = useCallback(
    async (file: File) => {
      const localId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = URL.createObjectURL(file);

      setAttachments((prev) => [
        ...prev,
        {
          localId,
          type: "image",
          url: previewUrl,
          previewUrl,
          name: file.name,
          mime: file.type,
          size: file.size,
          uploading: true,
        },
      ]);

      try {
        const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const path = `${user.id}/${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}.${ext}`;

        const { error: upErr } = await supabase.storage
          .from("chat-images")
          .upload(path, file, {
            cacheControl: "3600",
            upsert: false,
            contentType: file.type,
          });
        if (upErr) throw upErr;

        const {
          data: { publicUrl },
        } = supabase.storage.from("chat-images").getPublicUrl(path);

        setAttachments((prev) =>
          prev.map((a) =>
            a.localId === localId
              ? { ...a, url: publicUrl, uploading: false }
              : a,
          ),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Upload failed";
        toast.error(msg);
        setAttachments((prev) => prev.filter((a) => a.localId !== localId));
        URL.revokeObjectURL(previewUrl);
      }
    },
    [supabase, user.id],
  );

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      const slots = MAX_IMAGES - attachments.length;
      if (slots <= 0) {
        toast.error(`You can attach up to ${MAX_IMAGES} images per message`);
        return;
      }

      for (const f of list.slice(0, slots)) {
        if (!f.type.startsWith("image/")) {
          toast.error(`${f.name} is not an image`);
          continue;
        }
        if (f.size > MAX_IMAGE_BYTES) {
          toast.error(`${f.name} is larger than 8 MB`);
          continue;
        }
        uploadImage(f);
      }
    },
    [attachments.length, uploadImage],
  );

  const removeAttachment = useCallback((localId: string) => {
    setAttachments((prev) => {
      const found = prev.find((a) => a.localId === localId);
      if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((a) => a.localId !== localId);
    });
  }, []);

  const send = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? input).trim();
      const ready = attachments.filter((a) => !a.uploading);
      const stillUploading = attachments.some((a) => a.uploading);

      if (!text && ready.length === 0) return;
      if (sending) return;
      if (stillUploading) {
        toast.error("Wait for the image to finish uploading");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const outboundAttachments: Attachment[] = ready.map((a) => ({
        type: "image",
        url: a.url,
        name: a.name,
        mime: a.mime,
        size: a.size,
      }));

      const tempUserId = `local-user-${Date.now()}`;
      const tempAssistantId = `local-assistant-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        {
          id: tempUserId,
          role: "user",
          content: text,
          attachments: outboundAttachments,
        },
        { id: tempAssistantId, role: "assistant", content: "", pending: true },
      ]);

      // Clear composer
      setInput("");
      // Revoke local previews — public URLs are already stored
      attachments.forEach((a) => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
      setAttachments([]);
      setSending(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conversationId,
            message: text,
            attachments: outboundAttachments,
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
          if (!conversationId && resolvedConversationId) {
            router.replace(`/c/${resolvedConversationId}`);
          }
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        const message =
          err instanceof Error ? err.message : "Something went wrong";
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
    [
      attachments,
      conversationId,
      input,
      onConversationCreated,
      onConversationTouched,
      router,
      sending,
    ],
  );

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  const isEmpty = messages.length === 0;

  return (
    <div className="relative flex h-svh flex-1 flex-col">
      <div ref={scrollerRef} className="flex-1 overflow-y-auto">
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
        textareaRef={composerRef}
        value={input}
        onChange={setInput}
        onSubmit={() => send()}
        onKeyDown={handleKeyDown}
        sending={sending}
        attachments={attachments}
        onFiles={handleFiles}
        onRemoveAttachment={removeAttachment}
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
          a question or upload your kundli image and I will read the chart for
          you.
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
  const imgs = (message.attachments ?? []).filter((a) => a.type === "image");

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

      <div
        className={cn(
          "flex max-w-[85%] flex-col gap-1.5",
          isUser && "items-end",
        )}
      >
        <span className="text-xs font-medium text-muted-foreground">
          {isUser ? "You" : "Vaidik"}
        </span>

        {imgs.length > 0 ? (
          <div
            className={cn(
              "grid gap-1.5",
              imgs.length === 1 ? "grid-cols-1" : "grid-cols-2",
            )}
          >
            {imgs.map((img, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <a
                key={`${img.url}-${i}`}
                href={img.url}
                target="_blank"
                rel="noreferrer"
                className="overflow-hidden rounded-2xl border border-border/60"
              >
                <img
                  src={img.url}
                  alt={img.name ?? "attachment"}
                  className="h-48 w-full object-cover"
                />
              </a>
            ))}
          </div>
        ) : null}

        {message.content || (!isUser && message.pending) ? (
          <div
            className={cn(
              "rounded-3xl px-4 py-3 text-[15px] leading-relaxed",
              isUser
                ? "bg-primary text-primary-foreground rounded-tr-md"
                : "bg-muted/60 text-foreground rounded-tl-md border border-border/60",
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
        ) : null}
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
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  sending: boolean;
  attachments: LocalAttachment[];
  onFiles: (files: FileList | File[]) => void;
  onRemoveAttachment: (localId: string) => void;
};

function Composer({
  textareaRef,
  value,
  onChange,
  onSubmit,
  onKeyDown,
  sending,
  attachments,
  onFiles,
  onRemoveAttachment,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value, textareaRef]);

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      onFiles(e.target.files);
      e.target.value = "";
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      const imgs = Array.from(items).filter((f) => f.type.startsWith("image/"));
      if (imgs.length > 0) {
        e.preventDefault();
        onFiles(imgs);
      }
    }
  }

  const canSend =
    !sending &&
    (value.trim().length > 0 ||
      attachments.some((a) => !a.uploading) ||
      false) &&
    !attachments.some((a) => a.uploading);

  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-0 px-4 pb-6 pt-12 sm:px-6 lg:px-8">
      <div className="absolute inset-x-0 bottom-0 -z-10 h-36 bg-gradient-to-t from-background via-background/80 to-transparent" />

      <div
        className="pointer-events-auto mx-auto w-full max-w-3xl"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (e.dataTransfer.files.length > 0) {
            e.preventDefault();
            setDragOver(false);
            onFiles(e.dataTransfer.files);
          }
        }}
      >
        <form
          className={cn(
            "group/composer flex w-full flex-col gap-2 rounded-[28px] border border-border/70 bg-card/95 px-2 pb-2 pt-2 shadow-[0_8px_32px_-8px_rgba(180,83,9,0.18)] backdrop-blur",
            "transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15",
            dragOver && "border-primary/60 ring-2 ring-primary/25",
          )}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2 px-2 pt-1.5">
              {attachments.map((a) => (
                <AttachmentChip
                  key={a.localId}
                  att={a}
                  onRemove={() => onRemoveAttachment(a.localId)}
                />
              ))}
            </div>
          ) : null}

          <Textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={
              dragOver
                ? "Drop image to attach"
                : "Apne kundli ke baare mein kuch puchein…"
            }
            className={cn(
              "min-h-11 w-full resize-none border-0 bg-transparent px-3 py-2 text-[15px] shadow-none",
              "placeholder:text-muted-foreground/70",
              "focus-visible:ring-0 focus-visible:outline-none",
            )}
            disabled={sending}
          />

          <div className="flex items-center justify-between gap-2 px-1.5">
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                hidden
                onChange={onPick}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending}
                aria-label="Attach image"
                title="Attach image"
              >
                <Paperclip className="size-4" />
              </Button>
              <span className="hidden text-[11px] text-muted-foreground sm:inline">
                Press{" "}
                <kbd className="rounded border border-border/60 bg-muted/60 px-1 py-0.5 text-[10px] font-medium">
                  ⏎
                </kbd>{" "}
                to send,{" "}
                <kbd className="rounded border border-border/60 bg-muted/60 px-1 py-0.5 text-[10px] font-medium">
                  Shift + ⏎
                </kbd>{" "}
                for new line
              </span>
            </div>

            <Button
              type="submit"
              size="icon"
              disabled={!canSend}
              className={cn(
                "size-9 shrink-0 rounded-full transition-transform",
                canSend && "hover:scale-105 active:scale-95",
              )}
              aria-label="Send"
            >
              {sending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowUp className="size-4" />
              )}
            </Button>
          </div>
        </form>
      </div>

      <p className="pointer-events-none mt-2 text-center text-[11px] text-muted-foreground">
        Vaidik can be wrong. For life decisions, also consult a human pandit you
        trust.
      </p>
    </div>
  );
}

function AttachmentChip({
  att,
  onRemove,
}: {
  att: LocalAttachment;
  onRemove: () => void;
}) {
  return (
    <div className="group/att relative size-16 overflow-hidden rounded-xl border border-border/70 bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={att.previewUrl ?? att.url}
        alt={att.name ?? "attachment"}
        className="size-full object-cover"
      />
      {att.uploading ? (
        <div className="absolute inset-0 grid place-items-center bg-background/60 backdrop-blur-sm">
          <Loader2 className="size-4 animate-spin text-primary" />
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-foreground/0 transition group-hover/att:bg-foreground/30">
          <ImageIcon className="size-4 text-background opacity-0 transition group-hover/att:opacity-100" />
        </div>
      )}
      <button
        type="button"
        onClick={onRemove}
        className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-foreground/80 text-background opacity-0 shadow transition group-hover/att:opacity-100 hover:bg-foreground"
        aria-label="Remove attachment"
      >
        <X className="size-3" />
      </button>
    </div>
  );
}
