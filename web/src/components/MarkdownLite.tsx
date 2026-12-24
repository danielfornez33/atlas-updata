import type { ReactNode } from 'react';
import { cn } from '../lib/format';

const INLINE_PATTERN = /(__[^_\n]+__|\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_)/g;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = new RegExp(INLINE_PATTERN.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      nodes.push(
        <strong key={key} className="font-semibold text-mist-50">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key} className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[0.92em] text-mist-100">
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

/**
 * Renderizador Markdown mínimo y seguro para respuestas de IA:
 * negritas, cursivas, código en línea, listas, encabezados y saltos de línea.
 */
export function MarkdownLite({ text, className }: { text: string; className?: string }) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      const key = blockKey++;
      blocks.push(
        <ul key={key} className="list-disc space-y-1 pl-4 marker:text-mist-500">
          {items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      const key = blockKey++;
      blocks.push(
        <ol key={key} className="list-decimal space-y-1 pl-4 marker:text-mist-500">
          {items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      const key = blockKey++;
      blocks.push(
        <div key={key} className="text-[12.5px] font-semibold text-mist-50">
          {renderInline(trimmed.replace(/^#{1,6}\s+/, ''), `${key}`)}
        </div>,
      );
      i += 1;
      continue;
    }

    const key = blockKey++;
    blocks.push(
      <div key={key} className="whitespace-pre-wrap break-words">
        {renderInline(rawLine, `${key}`)}
      </div>,
    );
    i += 1;
  }

  return <div className={cn('space-y-1.5 break-words', className)}>{blocks}</div>;
}
