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
    // Up to the drop only: later migrations come after it.
    const through = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: MIGRATIONS.slice(0, dropTerms + 1),
    });
    await through.initialize();
    const termsColumn = async () =>
      (
        await through.query<{ nullable: string }[]>(
          `SELECT is_nullable AS nullable FROM information_schema.columns
           WHERE table_name = 'users' AND column_name = 'termsAcceptedAt'`,
        )
      )[0];

    await through.runMigrations();
    expect(await termsColumn()).toBeUndefined();
    expect(await through.query(`SELECT id FROM users`)).toEqual([{ id: 'u1' }]);

    // Reverting brings the column back, empty: the dates cannot be restored.
    await through.undoLastMigration();
    expect(await termsColumn()).toEqual({ nullable: 'YES' });
    expect(await through.query(`SELECT "termsAcceptedAt" FROM users`)).toEqual([
      { termsAcceptedAt: null },
    ]);
    await through.destroy();
  });

  it('make whoever added or was assigned an existing entry follow its chat, having read it', async () => {
    const entryChat = MIGRATIONS.findIndex(
      (migration) => migration.name === 'AddListEntryChat1795420000000',
    );
    const before = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: MIGRATIONS.slice(0, entryChat),
    });
    await before.initialize();
    await before.runMigrations();
    await before.query(
      `INSERT INTO users (id, "firstName", "lastName", username, "normalizedUsername", email, "normalizedEmail")
       VALUES ('ada', 'Ada', 'L', 'ada', 'ada', 'ada@example.com', 'ada@example.com'),
              ('bob', 'Bob', 'M', 'bob', 'bob', 'bob@example.com', 'bob@example.com')`,
    );
    await before.query(
      `INSERT INTO lists (id, "ownerId", name, icon, color) VALUES ('l1', 'ada', 'Courses', 'cart', '#2ecb70')`,
    );
    await before.query(
      `INSERT INTO list_sections (id, "listId", name, color, position) VALUES ('s1', 'l1', 'Frais', '#23c666', 0)`,
    );
    await before.query(
      `INSERT INTO list_entries (id, "listId", "sectionId", name, "addedByUserId", "assignedToUserId", position)
       VALUES ('mine', 'l1', 's1', 'Lait', 'ada', 'ada', 0),
              ('assigned', 'l1', 's1', 'Œufs', 'ada', 'bob', 1),
              ('orphan', 'l1', 's1', 'Pain', NULL, NULL, 2)`,
    );
    await before.destroy();

    await dataSource.runMigrations();

    expect(
      await dataSource.query(
        `SELECT "entryId", "userId", following FROM list_entry_followers ORDER BY "entryId", "userId"`,
      ),
    ).toEqual([
      { entryId: 'assigned', userId: 'ada', following: true },
      { entryId: 'assigned', userId: 'bob', following: true },
      { entryId: 'mine', userId: 'ada', following: true },
    ]);
    // Their chats were empty: what is written from now on is new to them.
    expect(
      await dataSource.query(
        `SELECT "entryId", "userId", "readAt" <= now() AS past FROM list_entry_chat_reads ORDER BY "entryId", "userId"`,
      ),
    ).toEqual([
      { entryId: 'assigned', userId: 'ada', past: true },
      { entryId: 'assigned', userId: 'bob', past: true },
      { entryId: 'mine', userId: 'ada', past: true },
    ]);
    expect(
      await dataSource.query(
        `SELECT DISTINCT "commentCount" AS count FROM list_entries`,
      ),
    ).toEqual([{ count: 0 }]);
  });

  it('move repeating objectives to the calendar period of today, or of a start still to come', async () => {
    const align = MIGRATIONS.findIndex(
      (migration) => migration.name === 'AlignObjectivePeriods1795660000000',
    );
    const before = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: MIGRATIONS.slice(0, align),
    });
    await before.initialize();
    await before.runMigrations();
    await before.query(
      `INSERT INTO users (id, "firstName", "lastName", username, "normalizedUsername", email, "normalizedEmail")
       VALUES ('ada', 'Ada', 'L', 'ada', 'ada', 'ada@example.com', 'ada@example.com')`,
    );
    // Started on the cadence of their start date, long ago or still to come.
    const objectives: [string, string | null, string, string | null][] = [
      ['past-month', null, 'monthly', '2020-01-15'],
      ['future-month', null, 'monthly', '2099-06-17'],
      ['future-week', null, 'weekly', '2099-06-17'],
      ['future-year', null, 'yearly', '2099-06-17'],
      ['once', null, 'none', null],
      ['child', 'past-month', 'none', '2020-01-15'],
    ];
    for (const [id, parentId, recurrence, periodStart] of objectives) {
      await before.query(
        `INSERT INTO objectives (id, "rootId", "parentId", "ownerId", title, category, completion, "startDate", recurrence, "periodStart")
         VALUES ($1, $2, $3, 'ada', 'Lire', 'personal', 'habit', '2020-01-15', $4, $5)`,
        [id, parentId ?? id, parentId, recurrence, periodStart],
      );
    }
    await before.destroy();

    await dataSource.runMigrations();

    const thisMonth = `${new Date().toISOString().slice(0, 7)}-01`;
    expect(
      await dataSource.query(
        `SELECT id, "periodStart" FROM objectives ORDER BY id`,
      ),
    ).toEqual([
      // A malformed child row is not a period: only top-level ones move.
      { id: 'child', periodStart: '2020-01-15' },
      { id: 'future-month', periodStart: '2099-06-01' },
      // 17 June 2099 is a Wednesday.
      { id: 'future-week', periodStart: '2099-06-15' },
      { id: 'future-year', periodStart: '2099-01-01' },
      { id: 'once', periodStart: null },
      { id: 'past-month', periodStart: thisMonth },
    ]);
  });

  // Every migration down and back: slower than the default 5 s on a cold server.
  it(
    'can be reverted down to an empty schema',
    { timeout: 30_000 },
    async () => {
      await dataSource.runMigrations();
      for (let i = 0; i < MIGRATIONS.length; i++) {
        await dataSource.undoLastMigration();
      }

      const tables = await dataSource.query<{ tablename: string }[]>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'migrations'`,
      );
      expect(tables).toEqual([]);
    },
  );
});
