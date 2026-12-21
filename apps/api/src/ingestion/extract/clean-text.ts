/**
 * Tidies extracted text without changing what it says. Full NFKC normalisation would turn 10² into
 * 102, so only ligatures and spaces are replaced.
 */
export function cleanText(text: string): string {
  return (
    text
      .replace(/\r\n?|[\u2028\u2029\f]/g, '\n')
      .replace(/[\ufb00-\ufb06]/g, (ligature) => ligature.normalize('NFKC'))
      .normalize('NFC')
      .replace(/[\u00a0\u2000-\u200a\u202f\u3000]/g, ' ')
      // Invisible characters and byte order marks. Postgres can't store null characters at all.
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0b\x0e-\x1f\x7f\u00ad\u200b\u2060\ufeff]/g, '')
      // Indentation can matter in Markdown, other runs of spaces don't.
      .replace(/(\S)[ \t]+/g, '$1 ')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+|\n+$/g, '')
  );
}
