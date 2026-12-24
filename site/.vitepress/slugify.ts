// GitHub's heading ids. VitePress' default keeps punctuation and decomposes
// Hangul, so the table of contents in docs/mcp.md only worked on GitHub.
export const slugify = (heading: string): string =>
  heading.normalize("NFC").trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s/g, "-");
