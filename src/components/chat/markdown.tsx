"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

export function Markdown({ content }: { content: string }) {
  return (
    <div
      className={cn(
        "prose prose-zinc max-w-none text-[15px] leading-relaxed",
        "prose-headings:font-heading prose-headings:tracking-tight prose-headings:text-foreground",
        "prose-h1:text-2xl prose-h2:text-xl prose-h3:text-lg",
        "prose-p:my-3 prose-p:text-foreground/90",
        "prose-strong:text-foreground prose-strong:font-semibold",
        "prose-li:my-1 prose-li:text-foreground/90",
        "prose-ul:my-3 prose-ol:my-3",
        "prose-blockquote:border-l-primary/50 prose-blockquote:text-foreground/70",
        "prose-a:text-primary prose-a:underline-offset-4 hover:prose-a:underline",
        "prose-code:rounded prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 prose-code:text-xs prose-code:before:content-none prose-code:after:content-none",
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
