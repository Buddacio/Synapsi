import React from 'react';
import { Check } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
  onToggleCheckbox?: (lineIndex: number) => void;
}

function renderInline(text: string): React.ReactNode[] {
  // Parse **bold**, *italic*, `code`, and [label](https://...) safely without dangerouslySetInnerHTML
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={keyIdx++} className="font-semibold text-slate-900 dark:text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={keyIdx++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[12px] text-blue-700 dark:text-blue-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (m) {
        tokens.push(
          <a
            key={keyIdx++}
            href={m[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:text-blue-700 dark:hover:text-blue-300"
          >
            {m[1]}
          </a>
        );
      } else {
        tokens.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

export const MarkdownView: React.FC<MarkdownViewProps> = ({ content, onToggleCheckbox }) => {
  if (!content.trim()) {
    return (
      <p className="text-xs text-slate-400 dark:text-slate-500 italic">
        Nessuna nota in Markdown. Passa a «Modifica» per aggiungere appunti, liste o checklist.
      </p>
    );
  }

  const lines = content.split('\n');

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1.5" />;
        }

        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="text-xs font-semibold text-slate-900 dark:text-slate-100 pt-1">
              {renderInline(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={i} className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-1">
              {renderInline(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={i} className="text-base font-bold text-slate-900 dark:text-slate-100 pt-1">
              {renderInline(trimmed.slice(2))}
            </h2>
          );
        }

        const checkMatch = trimmed.match(/^-\s*\[([ xX])\]\s*(.*)$/);
        if (checkMatch) {
          const checked = checkMatch[1].toLowerCase() === 'x';
          return (
            <button
              key={i}
              type="button"
              onClick={() => onToggleCheckbox?.(i)}
              className="w-full flex items-start gap-2 text-left py-0.5 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 rounded px-1 -mx-1 transition-colors"
            >
              <span
                className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                  checked
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                }`}
              >
                {checked && <Check className="w-3 h-3" strokeWidth={3} />}
              </span>
              <span className={checked ? 'line-through text-slate-400 dark:text-slate-500' : ''}>
                {renderInline(checkMatch[2])}
              </span>
            </button>
          );
        }

        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0" />
              <span>{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }

        if (trimmed.startsWith('> ')) {
          return (
            <blockquote
              key={i}
              className="px-2.5 py-1.5 rounded bg-slate-100/80 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 italic text-xs"
            >
              {renderInline(trimmed.slice(2))}
            </blockquote>
          );
        }

        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
};
