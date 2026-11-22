import { DataSource } from 'typeorm';
import { MIGRATIONS } from './migrations';
import {
  createTestDatabase,
  ENTITIES,
  TestDatabase,
} from './testing/test-database';

describe('migrations', () => {
  let database: TestDatabase;
  let dataSource: DataSource;

  beforeEach(async () => {
    database = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: database.url,
      entities: ENTITIES,
      migrations: MIGRATIONS,
    });
    await dataSource.initialize();
  });

  afterEach(async () => {
    await dataSource.destroy();
    await database.drop();
  });

  it('build exactly the schema the entities describe', async () => {
    await dataSource.runMigrations();

    // The SQL TypeORM would run to make the schema match the entities.
    const pending = await dataSource.driver.createSchemaBuilder().log();

    expect(pending.upQueries.map((query) => query.query)).toEqual([]);
  });

  it('keep the terms acceptance dates when signing in moves to the Synapse account', async () => {
    // A database as production had it: every migration before the switch, one user.
    const signInWithSynapse = MIGRATIONS.findIndex(
      (migration) => migration.name === 'SignInWithSynapse1788300000000',
    );
    const before = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: MIGRATIONS.slice(0, signInWithSynapse),
    });
    await before.initialize();
    await before.runMigrations();
    await before.query(
      `INSERT INTO users (id, "firstName", "lastName", username, "normalizedUsername",
         email, "normalizedEmail", "passwordHash", "termsAcceptedAt")
       VALUES ('u1', 'Ada', 'Lovelace', 'ada', 'ada', 'ada@example.com',
         'ada@example.com', 'scrypt$hash', '2026-10-01T08:00:00Z')`,
    );
    await before.destroy();
    // Up to the switch only: a later migration drops the dates altogether.
    const through = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: MIGRATIONS.slice(0, signInWithSynapse + 1),
    });
    await through.initialize();
    const termsDate = async () =>
      (
        await through.query<{ at: string }[]>(
          `SELECT to_char("termsAcceptedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') AS at FROM users WHERE id = 'u1'`,
        )
      )[0].at;

    await through.runMigrations();
    expect(await termsDate()).toBe('2026-10-01T08:00:00');

    await through.undoLastMigration();
    expect(await termsDate()).toBe('2026-10-01T08:00:00');
    await through.destroy();
  });

  it('drop the terms acceptance dates, which the Synapse account now records, and keep the users', async () => {
    const dropTerms = MIGRATIONS.findIndex(
      (migration) => migration.name === 'DropTermsAcceptance1795340000000',
    );
    const before = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: MIGRATIONS.slice(0, dropTerms),
    });
    await before.initialize();
    await before.runMigrations();
    await before.query(
      `INSERT INTO users (id, "firstName", "lastName", username, "normalizedUsername",
         email, "normalizedEmail", "termsAcceptedAt")
       VALUES ('u1', 'Ada', 'Lovelace', 'ada', 'ada', 'ada@example.com',
         'ada@example.com', '2026-10-01T08:00:00Z')`,
    );
    await before.destroy();
    const termsColumn = async () =>
      (
        await dataSource.query<{ nullable: string }[]>(
          `SELECT is_nullable AS nullable FROM information_schema.columns
           WHERE table_name = 'users' AND column_name = 'termsAcceptedAt'`,
        )
      )[0];

    await dataSource.runMigrations();
    expect(await termsColumn()).toBeUndefined();
    expect(await dataSource.query(`SELECT id FROM users`)).toEqual([
      { id: 'u1' },
    ]);

    // Reverting brings the column back, empty: the dates cannot be restored.
    await dataSource.undoLastMigration();
    expect(await termsColumn()).toEqual({ nullable: 'YES' });
    expect(
      await dataSource.query(`SELECT "termsAcceptedAt" FROM users`),
    ).toEqual([{ termsAcceptedAt: null }]);
  });

  it('can be reverted down to an empty schema', async () => {
    await dataSource.runMigrations();
    for (let i = 0; i < MIGRATIONS.length; i++) {
      await dataSource.undoLastMigration();
    }

    const tables = await dataSource.query<{ tablename: string }[]>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'migrations'`,
    );
    expect(tables).toEqual([]);
  });
});
