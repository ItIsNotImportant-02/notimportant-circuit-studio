import { useMemo } from 'react';
import katex from 'katex';

/** Vzorec v LaTeXu (KaTeX). Chybný zápis se ukáže jako text s chybou. */
export function Vzorec({ latex, blok = false }: { latex: string; blok?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, { displayMode: blok, throwOnError: true, output: 'html', strict: false });
    } catch (e) {
      return `<span style="color:var(--err)" title="${String((e as Error).message).replace(/"/g, '&quot;')}">${latex.replace(/</g, '&lt;')}</span>`;
    }
  }, [latex, blok]);
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
