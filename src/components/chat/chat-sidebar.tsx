"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import {
  MoreHorizontal,
  PenSquare,
  Sparkles,
  Trash2,
  LogOut,
  User,
  ChevronsUpDown,
} from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import type { ChatUser, Conversation } from "./types";

type Props = {
  user: ChatUser;
  fullName: string;
  conversations: Conversation[];
  activeId: string | null;
  onConversationsChange: (next: Conversation[]) => void;
  onNewChat: () => void;
};

export function ChatSidebar({
  user,
  fullName,
  conversations,
  activeId,
  onConversationsChange,
  onNewChat,
}: Props) {
  const router = useRouter();
  const { setOpenMobile, isMobile } = useSidebar();
  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [busy, setBusy] = useState(false);

  function handleNavigate(id: string) {
    if (isMobile) setOpenMobile(false);
    router.push(`/c/${id}`);
  }

  function startRename(c: Conversation) {
    setRenameTarget(c);
    setRenameValue(c.title);
  }

  async function commitRename() {
    if (!renameTarget) return;
    const title = renameValue.trim();
    if (!title) return;
    setBusy(true);
    const res = await fetch(`/api/conversations/${renameTarget.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(body.error ?? "Could not rename");
      return;
    }
    onConversationsChange(
      conversations.map((c) =>
        c.id === renameTarget.id ? { ...c, title } : c,
      ),
    );
    setRenameTarget(null);
  }

  async function handleDelete(c: Conversation) {
    if (!confirm(`Delete "${c.title}"? This cannot be undone.`)) return;
    const res = await fetch(`/api/conversations/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(body.error ?? "Could not delete");
      return;
    }
    const next = conversations.filter((x) => x.id !== c.id);
    onConversationsChange(next);
    if (activeId === c.id) {
      router.replace("/");
    }
  }

  async function handleSignOut() {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/auth/signout";
    document.body.appendChild(form);
    form.submit();
  }

  const initials = (fullName || user.email)
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <>
      <Sidebar collapsible="icon" className="border-r border-border/60">
        <SidebarHeader className="px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/"
              className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center"
            >
              <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                <Sparkles className="size-4" />
              </span>
              <span className="font-heading text-lg tracking-tight group-data-[collapsible=icon]:hidden">
                Vaidik
              </span>
            </Link>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (isMobile) setOpenMobile(false);
              onNewChat();
            }}
            className="mt-3 w-full justify-start gap-2 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0"
          >
            <PenSquare className="size-4" />
            <span className="group-data-[collapsible=icon]:hidden">
              New consultation
            </span>
          </Button>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>History</SidebarGroupLabel>
            <SidebarGroupContent>
              {conversations.length === 0 ? (
                <p className="px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                  Your past consultations will appear here.
                </p>
              ) : (
                <SidebarMenu>
                  {conversations.map((c) => (
                    <SidebarMenuItem key={c.id}>
                      <SidebarMenuButton
                        isActive={c.id === activeId}
                        onClick={() => handleNavigate(c.id)}
                        tooltip={c.title}
                        className="flex flex-col items-start gap-0.5 h-auto py-2"
                      >
                        <span className="line-clamp-1 text-sm">{c.title}</span>
                        <span className="line-clamp-1 text-[11px] text-muted-foreground">
                          {formatDistanceToNow(new Date(c.updated_at), {
                            addSuffix: true,
                          })}
                        </span>
                      </SidebarMenuButton>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <SidebarMenuAction
                            showOnHover
                            aria-label="Conversation options"
                          >
                            <MoreHorizontal className="size-4" />
                          </SidebarMenuAction>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          side="right"
                          className="w-44"
                        >
                          <DropdownMenuItem onClick={() => startRename(c)}>
                            <PenSquare className="mr-2 size-4" /> Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={() => handleDelete(c)}
                          >
                            <Trash2 className="mr-2 size-4" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-border/50 p-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton
                    size="lg"
                    className="data-[state=open]:bg-accent"
                    tooltip={fullName || user.email}
                  >
                    <Avatar className="size-8 rounded-lg">
                      {user.avatarUrl ? (
                        <AvatarImage src={user.avatarUrl} alt={fullName} />
                      ) : null}
                      <AvatarFallback className="rounded-lg bg-primary/10 text-primary font-medium">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                      <span className="truncate font-medium">
                        {fullName || "Seeker"}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </span>
                    </div>
                    <ChevronsUpDown className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  side="top"
                  className="w-[--radix-dropdown-menu-trigger-width] min-w-56"
                >
                  <DropdownMenuItem asChild>
                    <Link href="/onboarding">
                      <User className="mr-2 size-4" /> Edit birth details
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={handleSignOut}
                    className="text-destructive focus:text-destructive"
                  >
                    <LogOut className="mr-2 size-4" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <Dialog
        open={!!renameTarget}
        onOpenChange={(o) => !o && setRenameTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename consultation</DialogTitle>
            <DialogDescription>
              Give this consultation a clearer title.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
            }}
            placeholder="Title"
            autoFocus
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRenameTarget(null)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button onClick={commitRename} disabled={busy || !renameValue.trim()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
