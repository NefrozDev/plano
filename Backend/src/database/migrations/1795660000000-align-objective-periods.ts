import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Periods now follow the calendar (week from Monday, month from the 1st, year
 * from 1 January). Each repeating objective moves to the calendar period of
 * today, or of its start when that is still to come, so what was logged since
 * that period began counts at once; past periods stay in the history as they
 * were recorded.
 */
export class AlignObjectivePeriods1795660000000 implements MigrationInterface {
  readonly name = 'AlignObjectivePeriods1795660000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "objectives"
      SET "periodStart" = to_char(
        date_trunc(
          CASE "recurrence"
            WHEN 'weekly' THEN 'week'
            WHEN 'monthly' THEN 'month'
            ELSE 'year'
          END,
          greatest("periodStart"::date, (now() AT TIME ZONE 'UTC')::date)
        ),
        'YYYY-MM-DD'
      )
      WHERE "parentId" IS NULL
        AND "recurrence" <> 'none'
        AND "periodStart" IS NOT NULL
    `);
  }

  async down(): Promise<void> {
    // The former start dates are not kept; the aligned ones stay valid.
  }
}
