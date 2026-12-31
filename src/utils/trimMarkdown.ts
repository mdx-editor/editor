// Markdown padding can be discarded. Nonbreaking spaces are part of the document.
export function trimMarkdown(value: string) {
  let start = 0
  let end = value.length
  while (start < end && /[ \t\r\n\uFEFF]/.test(value[start])) start++
  while (end > start && /[ \t\r\n]/.test(value[end - 1])) end--
  return value.slice(start, end)
}
