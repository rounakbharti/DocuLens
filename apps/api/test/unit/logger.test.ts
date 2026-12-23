import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stdout } from 'node:process';
import { expect, it, vi } from 'vitest';
import { consoleAndFiles, createLogger } from '../../src/lib/logger.js';

it('writes the log to the console and to a file', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'doculens-log-'));
  const console = vi.spyOn(stdout, 'write').mockReturnValue(true);
  try {
    const logger = createLogger('info', await consoleAndFiles(path.join(folder, 'logs/api.log')));
    logger.info({ reason: 'status 503' }, 'ai request');
    const files = await readdir(path.join(folder, 'logs'));
    expect(files).toEqual(['api.1.log']);
    expect(await readFile(path.join(folder, 'logs/api.1.log'), 'utf8')).toContain('status 503');
    expect(console.mock.calls.flat().join('')).toContain('status 503');
  } finally {
    console.mockRestore();
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
});
