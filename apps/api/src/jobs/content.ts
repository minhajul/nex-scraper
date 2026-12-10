import type { ScrapeJobKind } from './repository';

export interface ContentPage {
  url: string;
  title: string;
  markdown: string;
}

export function jobMarkdown(kind: ScrapeJobKind, pages: ContentPage[]): string {
  if (kind !== 'crawl') return pages.map((page) => page.markdown).join('\n\n');
  return pages.map((page) => `# ${page.title}\n\nSource: ${page.url}\n\n${page.markdown}`).join('\n\n---\n\n');
}
