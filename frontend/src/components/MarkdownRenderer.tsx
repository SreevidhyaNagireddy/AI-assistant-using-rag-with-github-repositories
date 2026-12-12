import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";

interface MarkdownRendererProps {
  content: string;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  return (
    <div className="prose prose-invert prose-sm max-w-none text-zinc-200 leading-relaxed space-y-2">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const raw = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return (
                <CodeBlock
                  code={raw}
                  language={match ? match[1] : "plaintext"}
                  showLineNumbers={false}
                />
              );
            }
            return (
              <code
                className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12px] text-cyan-300 border border-white/10"
                {...props}
              >
                {children}
              </code>
            );
          },
          h1: ({ children }) => (
            <h1 className="font-display mt-4 mb-2 text-lg font-semibold text-white">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-display mt-3.5 mb-1.5 text-base font-semibold text-white">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-display mt-3 mb-1 text-sm font-semibold text-cyan-200">{children}</h3>
          ),
          ul: ({ children }) => (
            <ul className="my-2 list-disc space-y-1 pl-5 text-zinc-300">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-2 list-decimal space-y-1 pl-5 text-zinc-300">{children}</ol>
          ),
          p: ({ children }) => <p className="my-1.5 text-zinc-200">{children}</p>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-cyan-400 underline decoration-cyan-500/40 hover:text-cyan-300"
            >
              {children}
            </a>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-cyan-500/70 pl-3 text-zinc-400 italic">
              {children}
            </blockquote>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
