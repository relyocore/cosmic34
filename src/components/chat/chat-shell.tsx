"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { ChatSidebar } from "./chat-sidebar";
import { ChatPanel } from "./chat-panel";
import type { ChatProfile, ChatUser, Conversation, Message } from "./types";

type Props = {
  user: ChatUser;
  profile: ChatProfile;
  initialConversations: Conversation[];
  activeConversationId: string | null;
  initialMessages: Message[];
};

export function ChatShell({
  user,
  profile,
  initialConversations,
  activeConversationId,
  initialMessages,
}: Props) {
  const router = useRouter();
  const [conversations, setConversations] =
    useState<Conversation[]>(initialConversations);

  const handleConversationCreated = useCallback(
    (id: string) => {
      const newConv: Conversation = {
        id,
        title: "New consultation",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      setConversations((prev) => {
        if (prev.some((c) => c.id === id)) return prev;
        return [newConv, ...prev];
      });
      // Refresh server state to fetch the right title
      router.refresh();
    },
    [router],
  );

  const handleConversationTouched = useCallback((id: string) => {
    setConversations((prev) => {
      const found = prev.find((c) => c.id === id);
      if (!found) return prev;
      const next = [
        { ...found, updated_at: new Date().toISOString() },
        ...prev.filter((c) => c.id !== id),
      ];
      return next;
    });
  }, []);

  const handleNewChat = useCallback(() => {
    if (activeConversationId) {
      router.push("/");
    } else {
      router.refresh();
    }
  }, [activeConversationId, router]);

  return (
    <SidebarProvider>
      <ChatSidebar
        user={user}
        fullName={profile.full_name}
        conversations={conversations}
        activeId={activeConversationId}
        onConversationsChange={setConversations}
        onNewChat={handleNewChat}
      />
      <SidebarInset className="bg-background">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-border/60 bg-background/80 px-4 backdrop-blur">
          <SidebarTrigger />
          <div className="ml-1 flex flex-col leading-tight">
            <span className="text-xs uppercase tracking-wider text-muted-foreground">
              Vaidik · AI Pandit
            </span>
            <span className="text-sm font-medium">
              {activeConversationId
                ? conversations.find((c) => c.id === activeConversationId)
                    ?.title ?? "Consultation"
                : "New consultation"}
            </span>
          </div>
        </header>
        <ChatPanel
          user={user}
          profile={profile}
          conversationId={activeConversationId}
          initialMessages={initialMessages}
          onConversationCreated={handleConversationCreated}
          onConversationTouched={handleConversationTouched}
        />
      </SidebarInset>
    </SidebarProvider>
  );
}
