import { describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrations.js';

describe('runMigrations', () => {
  it('refuses to set the API up with a role other than the restricted one', async () => {
    const adminUrl = 'postgresql://doculens:doculens@localhost:5440/doculens';

    await expect(runMigrations({ adminUrl, appUrl: adminUrl })).rejects.toThrow(/doculens_app/);
  });
});
