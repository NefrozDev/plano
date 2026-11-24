import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableCheck,
  TableForeignKey,
  TableIndex,
} from 'typeorm';

/** People a user blocked: hidden from each other, never friends or contacts. */
export class CreateUserBlocks1795500000000 implements MigrationInterface {
  readonly name = 'CreateUserBlocks1795500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'user_blocks',
        columns: [
          { name: 'blockerId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'blockedId', type: 'varchar', length: '36', isPrimary: true },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
        ],
        checks: [
          new TableCheck({
            name: 'CHK_user_blocks_not_self',
            expression: '"blockerId" <> "blockedId"',
          }),
        ],
      }),
    );
    // The primary key serves lookups by blocker; this one, by the person blocked.
    await queryRunner.createIndex(
      'user_blocks',
      new TableIndex({
        name: 'IDX_user_blocks_blocked',
        columnNames: ['blockedId'],
      }),
    );
    await queryRunner.createForeignKeys('user_blocks', [
      new TableForeignKey({
        name: 'FK_user_blocks_blocker',
        columnNames: ['blockerId'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        name: 'FK_user_blocks_blocked',
        columnNames: ['blockedId'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
    ]);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('user_blocks');
  }
}
