import React, { useMemo, useState } from "react";
import hljs from "highlight.js";
import { Check, Copy, FileCode2 } from "lucide-react";

interface CodeBlockProps {
  code: string;
  language?: string;
  title?: string;
  startLine?: number;
  highlightRange?: [number, number] | null;
  showLineNumbers?: boolean;
  maxHeightClass?: string;
}

const LANGUAGE_ALIASES: Record<string, string> = {
  tsx: "typescript",
  c_sharp: "csharp",
  text: "plaintext",
  dockerfile: "dockerfile",
  makefile: "makefile",
};

export const CodeBlock: React.FC<CodeBlockProps> = ({
  code,
  language = "plaintext",
  title,
  startLine = 1,
  highlightRange = null,
  showLineNumbers = true,
  maxHeightClass = "max-h-[460px]",
}) => {
  const [copied, setCopied] = useState(false);

  const normalizedLang = useMemo(() => {
    const lower = (language || "plaintext").toLowerCase();
    return LANGUAGE_ALIASES[lower] || lower;
  }, [language]);

  const highlightedLines = useMemo(() => {
    const lines = code.split("\n");
    try {
      const hasLang = hljs.getLanguage(normalizedLang);
      const html = hasLang
        ? hljs.highlight(code, { language: normalizedLang, ignoreIllegals: true }).value
        : hljs.highlightAuto(code).value;
      const splitHtml = html.split("\n");
      if (splitHtml.length === lines.length) {
        return splitHtml;
      }
    } catch {
      // Fallback to raw escaped text per line
    }
    return lines.map((line) =>
      line
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
    );
  }, [code, normalizedLang]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-white/[0.08] bg-[#070a10] shadow-lg">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#0d121c] px-3.5 py-2 text-xs text-zinc-400">
        <div className="flex items-center gap-2 truncate">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span className="truncate font-mono text-zinc-200">
            {title || normalizedLang}
          </span>
          {title && (
            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              {normalizedLang}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-cyan-500/50 hover:bg-white/[0.08] hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <div className={`overflow-auto ${maxHeightClass} p-3 font-mono text-[12.5px] leading-relaxed`}>
        <table className="w-full border-collapse">
          <tbody>
            {highlightedLines.map((lineHtml, idx) => {
              const lineNum = startLine + idx;
              const isHighlighted =
                highlightRange !== null &&
                lineNum >= highlightRange[0] &&
                lineNum <= highlightRange[1];
              return (
                <tr
                  key={lineNum}
                  className={
                    isHighlighted
                      ? "bg-cyan-500/15"
                      : "hover:bg-white/[0.03]"
                  }
                >
                  {showLineNumbers && (
                    <td className="w-10 select-none pr-4 text-right align-top text-[11px] text-zinc-600">
                      {lineNum}
                    </td>
                  )}
                  <td
                    className="whitespace-pre text-zinc-200"
                    dangerouslySetInnerHTML={{ __html: lineHtml || " " }}
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
