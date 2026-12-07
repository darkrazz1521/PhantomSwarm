import React from "react";

function renderInline(text) {
  const parts = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={`b-${idx++}`} className="font-semibold text-rose-50">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`c-${idx++}`}
          className="px-1.5 py-0.5 rounded bg-[#07040C] border border-rose-200/15 text-sky-300 font-mono text-[12px] break-all"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length ? parts : text;
}

export default function MarkdownPreview({ markdown }) {
  if (!markdown) {
    return <p className="text-sm text-rose-200/50 italic">No Markdown content available.</p>;
  }

  const lines = String(markdown).split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <div
          key={`code-${i}`}
          className="my-3 rounded-xl border border-rose-200/15 bg-[#07040C]/90 overflow-hidden max-w-full"
        >
          {lang && (
            <div className="px-3 py-1 border-b border-rose-200/12 text-[10px] font-mono uppercase tracking-wider text-rose-200/65 bg-white/[0.02]">
              {lang}
            </div>
          )}
          <pre className="p-3.5 overflow-x-auto max-w-full text-xs font-mono text-rose-200/95 whitespace-pre-wrap break-words leading-relaxed">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("# ")) {
      blocks.push(
        <h1
          key={`h1-${i}`}
          className="font-display text-lg font-bold text-rose-50 pb-2 border-b border-rose-200/15 mb-3"
        >
          {renderInline(line.slice(2))}
        </h1>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("## ")) {
      blocks.push(
        <h2
          key={`h2-${i}`}
          className="text-sm font-semibold uppercase tracking-wider text-rose-300 mt-5 mb-2"
        >
          {renderInline(line.slice(3))}
        </h2>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <h3 key={`h3-${i}`} className="text-sm font-semibold text-purple-200 mt-4 mb-1.5">
          {renderInline(line.slice(4))}
        </h3>,
      );
      i += 1;
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const listItems = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*]\s+/, "");
        const checkboxMatch = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
        if (checkboxMatch) {
          const checked = checkboxMatch[1].toLowerCase() === "x";
          listItems.push(
            <li key={`li-${i}`} className="flex items-start gap-2 text-sm text-rose-100/80 leading-relaxed">
              <span
                className={`mt-1 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 text-[10px] font-mono ${
                  checked
                    ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                    : "border-rose-200/25 bg-[#07040C]"
                }`}
              >
                {checked ? "x" : ""}
              </span>
              <span className="min-w-0 break-words">{renderInline(checkboxMatch[2])}</span>
            </li>,
          );
        } else {
          listItems.push(
            <li key={`li-${i}`} className="text-sm text-rose-100/80 leading-relaxed flex items-start gap-2">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-rose-400/80 shrink-0" />
              <span className="min-w-0 break-words">{renderInline(rawItem)}</span>
            </li>,
          );
        }
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 my-2">
          {listItems}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const orderedItems = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const match = lines[i].match(/^\s*(\d+)\.\s+(.*)$/);
        orderedItems.push(
          <li key={`oli-${i}`} className="text-sm text-rose-100/80 leading-relaxed flex items-start gap-2">
            <span className="font-mono text-xs text-purple-300 mt-0.5 shrink-0">{match[1]}.</span>
            <span className="min-w-0 break-words">{renderInline(match[2])}</span>
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1.5 my-2">
          {orderedItems}
        </ol>,
      );
      continue;
    }

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-sm text-rose-100/80 leading-relaxed my-2 break-words">
        {renderInline(line)}
      </p>,
    );
    i += 1;
  }

  return <div className="space-y-1 min-w-0">{blocks}</div>;
}
