import type { Citation } from '@doculens/shared';

/** The document or the version that was quoted is gone. */
export const isDeleted = ({ quote }: Citation) => quote === null;

export const isNewerVersion = ({ versionNo }: Citation) => versionNo !== null && versionNo > 1;

export function sourceName(citation: Citation) {
  if (isDeleted(citation)) return 'deleted';
  const version = isNewerVersion(citation) ? ` v${citation.versionNo}` : '';
  const page = citation.page === null ? '' : `, page ${citation.page}`;
  return `${citation.documentTitle}${version}${page}`;
}
