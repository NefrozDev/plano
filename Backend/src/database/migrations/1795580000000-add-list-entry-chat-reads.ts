import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableForeignKey,
  TableIndex,
} from 'typeorm';

/** When each person last opened an entry's chat, so newer messages stand out. */
export class AddListEntryChatReads1795580000000 implements MigrationInterface {
  readonly name = 'AddListEntryChatReads1795580000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'list_entry_chat_reads',
        columns: [
          { name: 'entryId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'userId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'readAt', type: 'timestamptz' },
        ],
      }),
    );
    await queryRunner.createIndex(
      'list_entry_chat_reads',
      new TableIndex({
        name: 'IDX_list_entry_chat_reads_user',
        columnNames: ['userId'],
      }),
    );
    await queryRunner.createForeignKeys('list_entry_chat_reads', [
      new TableForeignKey({
        name: 'FK_list_entry_chat_reads_entry',
        columnNames: ['entryId'],
        referencedTableName: 'list_entries',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        name: 'FK_list_entry_chat_reads_user',
        columnNames: ['userId'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
    ]);

    // Whoever already takes part has seen the messages so far: only later ones are new.
    await queryRunner.query(
      `INSERT INTO list_entry_chat_reads ("entryId", "userId", "readAt")
       SELECT "entryId", "userId", now() FROM list_entry_followers`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('list_entry_chat_reads');
  }
}
