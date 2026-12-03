const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface SplitTileName {
  /** The first visual line ends at a character boundary, even inside a word. */
  first: string;
  /** The start of the second line immediately follows the first. */
  continuation: string;
  /** The end stays visible when the omitted middle is too long for two lines. */
  suffix: string;
}

/** Widths are in approximate ems; CSS gives the suffix priority if a font is wider. */
export function splitTileName(name: string): SplitTileName | null {
  const graphemes = Array.from(segmenter.segment(name), ({ segment }) => segment);
  const width = (glyph: string) => {
    const code = glyph.codePointAt(0) ?? 0;
    if (code >= 0x2e80 || /\p{Extended_Pictographic}/u.test(glyph)) return 1;
    if (/[il.,:;!'| ]/.test(glyph)) return 0.3;
    if (/[mwMW@#%]/.test(glyph)) return 0.85;
    return 0.55;
  };
  const take = (from: number, to: number, budget: number) => {
    let cursor = from;
    let total = 0;
    while (cursor < to && total + width(graphemes[cursor]) <= budget) {
      total += width(graphemes[cursor]);
      cursor += 1;
    }
    return cursor;
  };

  const firstEnd = take(0, graphemes.length, 6.5);
  if (take(firstEnd, graphemes.length, 6.5) === graphemes.length) return null;

  let continuationEnd = take(firstEnd, graphemes.length, 1.4);
  if (continuationEnd === firstEnd) continuationEnd += 1;
  let suffixStart = graphemes.length;
  let suffixWidth = 0;
  while (suffixStart > continuationEnd && suffixWidth + width(graphemes[suffixStart - 1]) <= 4.2) {
    suffixStart -= 1;
    suffixWidth += width(graphemes[suffixStart]);
  }
  if (suffixStart <= continuationEnd) return null;

  return {
    first: graphemes.slice(0, firstEnd).join(''),
    continuation: graphemes.slice(firstEnd, continuationEnd).join(''),
    suffix: graphemes.slice(suffixStart).join(''),
  };
}
