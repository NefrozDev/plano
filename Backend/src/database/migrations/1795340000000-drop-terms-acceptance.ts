import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Plano has no terms of its own any more: the Synapse account's terms cover
 * every Synapse Engineering app and record their acceptance at sign-up.
 */
export class DropTermsAcceptance1795340000000 implements MigrationInterface {
  readonly name = 'DropTermsAcceptance1795340000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('users', 'termsAcceptedAt');
  }

  // The dates are gone: the column comes back empty, as for someone who never accepted.
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'users',
      new TableColumn({
        name: 'termsAcceptedAt',
        type: 'timestamptz',
        isNullable: true,
      }),
    );
  }
}
