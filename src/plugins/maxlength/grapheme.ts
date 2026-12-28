let segmenter: Intl.Segmenter | undefined

/** The limit uses UTF-16 units, but a commit must end at a whole grapheme. */
export function fittingPrefix(text: string, capacity: number): number {
  if (capacity <= 0) return 0
  if (capacity >= text.length) return text.length
  // Older engines cannot reliably split joined emoji or combining sequences.
  if (typeof Intl.Segmenter !== 'function') return /^[ -~]+$/.test(text) ? capacity : 0
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return segmenter.segment(text).containing(capacity)?.index ?? 0
}
