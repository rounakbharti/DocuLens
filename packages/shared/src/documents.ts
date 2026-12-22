import { z } from 'zod';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const FILE_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
} as const;

export type FileExtension = keyof typeof FILE_TYPES;

/** The file's extension when it is one we accept. */
export function fileExtension(filename: string): FileExtension | undefined {
  const extension = /\.([^.]+)$/.exec(filename)?.[1]?.toLowerCase();
  return extension && Object.hasOwn(FILE_TYPES, extension)
    ? (extension as FileExtension)
    : undefined;
}

export const DocumentVersion = z.object({
  id: z.uuid(),
  versionNo: z.number().int(),
  filename: z.string(),
  mime: z.string(),
  sizeBytes: z.number().int(),
  /** Null for formats without pages. */
  pageCount: z.number().int().nullable(),
  status: z.enum(['queued', 'processing', 'ready', 'failed']),
  progress: z.number().int(),
  error: z.string().nullable(),
  /** Set while a queued version waits for a new daily AI quota. */
  waitingUntil: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const DocumentSummary = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** The version answers come from. Null until one has been processed. */
  activeVersion: DocumentVersion.nullable(),
  latestVersion: DocumentVersion,
  /** Questions that the active version answers. */
  suggestedQuestions: z.array(z.string()),
});

/** Versions are listed newest first. */
export const DocumentDetail = DocumentSummary.extend({
  versions: z.array(DocumentVersion),
  /** How many passages the active version was split into. */
  chunkCount: z.number().int(),
  /** Describes the active version. Null if it could not be summarised. */
  summary: z.string().nullable(),
  keyTopics: z.array(z.string()),
  /** What to know about how the active version was read, such as pages that were scans. */
  notes: z.array(z.string()),
});

export const DocumentList = z.object({ documents: z.array(DocumentSummary) });

export type DocumentVersion = z.infer<typeof DocumentVersion>;
export type DocumentSummary = z.infer<typeof DocumentSummary>;
export type DocumentDetail = z.infer<typeof DocumentDetail>;
export type DocumentList = z.infer<typeof DocumentList>;
