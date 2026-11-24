import type { EntityManager } from 'typeorm';
import { UserBlock } from './user-block.entity';

/**
 * Everyone hidden from `userId` because one of them blocked the other: the
 * blocked person must not see the blocker any more than the other way round.
 * A plain function over the manager, so friends and groups can apply it
 * without depending on the blocks module.
 */
export async function hiddenUserIds(
  manager: EntityManager,
  userId: string,
): Promise<Set<string>> {
  const rows = await manager.find(UserBlock, {
    where: [{ blockerId: userId }, { blockedId: userId }],
  });
  return new Set(
    rows.map((row) =>
      row.blockerId === userId ? row.blockedId : row.blockerId,
    ),
  );
}

/** Whether either of the two blocked the other. */
export function isHidden(
  manager: EntityManager,
  userId: string,
  otherId: string,
): Promise<boolean> {
  return manager.exists(UserBlock, {
    where: [
      { blockerId: userId, blockedId: otherId },
      { blockerId: otherId, blockedId: userId },
    ],
  });
}
