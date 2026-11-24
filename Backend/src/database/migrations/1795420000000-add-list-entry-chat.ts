import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableColumn,
  TableForeignKey,
  TableIndex,
} from 'typeorm';

/** A chat on each list entry, and who is told of its messages. */
export class AddListEntryChat1795420000000 implements MigrationInterface {
  readonly name = 'AddListEntryChat1795420000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'list_entries',
      new TableColumn({ name: 'commentCount', type: 'integer', default: 0 }),
    );

    await queryRunner.createTable(
      new Table({
        name: 'list_entry_comments',
        columns: [
          { name: 'id', type: 'varchar', length: '36', isPrimary: true },
          { name: 'entryId', type: 'varchar', length: '36' },
          { name: 'authorId', type: 'varchar', length: '36', isNullable: true },
          { name: 'body', type: 'varchar', length: '1000' },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
    );
    await queryRunner.createIndex(
      'list_entry_comments',
      new TableIndex({
        name: 'IDX_list_entry_comments_entry',
        columnNames: ['entryId', 'createdAt'],
      }),
    );
    await queryRunner.createForeignKeys('list_entry_comments', [
      new TableForeignKey({
        name: 'FK_list_entry_comments_entry',
        columnNames: ['entryId'],
        referencedTableName: 'list_entries',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        name: 'FK_list_entry_comments_author',
        columnNames: ['authorId'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'SET NULL',
      }),
    ]);

    await queryRunner.createTable(
      new Table({
        name: 'list_entry_followers',
        columns: [
          { name: 'entryId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'userId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'following', type: 'boolean' },
        ],
      }),
    );
    await queryRunner.createIndex(
      'list_entry_followers',
      new TableIndex({
        name: 'IDX_list_entry_followers_user',
        columnNames: ['userId'],
      }),
    );
    await queryRunner.createForeignKeys('list_entry_followers', [
      new TableForeignKey({
        name: 'FK_list_entry_followers_entry',
        columnNames: ['entryId'],
        referencedTableName: 'list_entries',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        name: 'FK_list_entry_followers_user',
        columnNames: ['userId'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
    ]);

    // Existing entries are followed by whoever added them and whoever they are assigned to.
    await queryRunner.query(
      `INSERT INTO list_entry_followers ("entryId", "userId", following)
       SELECT id, "addedByUserId", true FROM list_entries WHERE "addedByUserId" IS NOT NULL
       UNION
       SELECT id, "assignedToUserId", true FROM list_entries WHERE "assignedToUserId" IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('list_entry_followers');
    await queryRunner.dropTable('list_entry_comments');
    await queryRunner.dropColumn('list_entries', 'commentCount');
  }
}
