declare module 'pino-roll' {
  interface Options {
    /** A number is added in front of the extension. */
    file: string;
    /** When to start the next file, such as "5m" for 5 MB. */
    size?: string;
    limit?: {
      /** How many files to keep in addition to the current one. */
      count: number;
      removeOtherLogFiles?: boolean;
    };
    mkdir?: boolean;
    sync?: boolean;
  }

  export default function roll(options: Options): Promise<{ write: (line: string) => void }>;
}
