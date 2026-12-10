/**
 * Markdown made readable as plain text: images removed, links reduced to their
 * text, heading, quote, list and emphasis markers dropped, whitespace collapsed.
 * Used for search snippets and quoted passages, which are shown as text.
 */
export function plainText(markdown: string): string {
  return stripMarkdown(markdown).replace(/\s+/g, ' ').trim();
}

/**
 * The same clean-up, keeping line breaks and Markdown structure (headings,
 * lists, emphasis), for the pages Claude reads: image links and link URLs are
 * noise there, and quotes taken from them should read as sentences.
 */
export function readableMarkdown(markdown: string): string {
  return (
    markdown
      // Images, including linked images: ![alt](src) and [![alt](src)](href)
      .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      // Links keep their text: [text](href) -> text
      .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
      // Snippets can start or end inside a link: drop the cut-off parts.
      .replace(/\]\((?:[^()\s]|\([^)]*\))*\)/g, '')
      .replace(/!?\[[^\]\n]*$/, '')
      .replace(/^[^[\n]*?\]\(\S*$/, '')
      // Lines left empty by removed images
      .replace(/^[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

function stripMarkdown(markdown: string): string {
  return readableMarkdown(markdown)
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, '');
}
