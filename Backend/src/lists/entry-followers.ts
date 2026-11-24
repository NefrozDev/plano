import type { EntityManager } from 'typeorm';
import { ListEntryFollower } from './entities/list-entry-follower.entity';

/**
 * These people now follow the entry's chat, unless they already chose either
 * way: someone who unfollowed it is not followed again by being assigned it.
 */
export async function followUnlessChosen(
  manager: EntityManager,
  entryId: string,
  userIds: readonly string[],
): Promise<void> {
  if (!userIds.length) return;
  await manager
    .createQueryBuilder()
    .insert()
    .into(ListEntryFollower)
    .values(userIds.map((userId) => ({ entryId, userId, following: true })))
    .orIgnore()
    .execute();
}

/** Records the person's own choice, which replaces any earlier one. */
export async function setFollowing(
  manager: EntityManager,
  entryId: string,
  userId: string,
  following: boolean,
): Promise<void> {
  await manager.upsert(ListEntryFollower, { entryId, userId, following }, [
    'entryId',
    'userId',
  ]);
}
