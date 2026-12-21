import { MAX_FILE_BYTES } from '@doculens/shared';

const MB = 1024 * 1024;

export interface Limits {
  /** Sign-up and login attempts per minute, for each address and for each email. */
  authAttemptsPerMinute: number;
  uploadsPerMinute: number;
  questionsPerMinute: number;
  questionsPerDay: number;
  fileBytes: number;
  pagesPerDocument: number;
  /** Scans and pages with complicated tables, which are read by the language model. */
  visualPagesPerDocument: number;
  /** Extracted text, for formats where pages can't be counted. */
  charactersPerDocument: number;
  documentsPerUser: number;
  /** Counts every stored version. */
  storageBytesPerUser: number;
}

export const defaultLimits: Limits = {
  authAttemptsPerMinute: 10,
  uploadsPerMinute: 20,
  questionsPerMinute: 10,
  questionsPerDay: 200,
  fileBytes: MAX_FILE_BYTES,
  pagesPerDocument: 500,
  visualPagesPerDocument: 60,
  charactersPerDocument: 2_000_000,
  documentsPerUser: 50,
  storageBytesPerUser: 200 * MB,
};
