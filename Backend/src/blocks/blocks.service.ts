import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { BlockedUser } from '@plano/common';
import { DataSource } from 'typeorm';
import { DatabaseWriteLockService } from '../database/database-write-lock.service';
import { errorCode } from '../errors/error-code';
import { Friendship } from '../friends/friendship.entity';
import { LiveEventsService } from '../live/live-events.service';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/user.entity';
import { toPublicUser } from '../users/user.mapper';
import { UserBlock } from './user-block.entity';

function toBlockedUser(row: UserBlock): BlockedUser {
  return {
    ...toPublicUser(row.blocked),
    blockedAt: row.createdAt.toISOString(),
  };
}

/**
 * Blocking ends the friendship or request between two people and keeps them
 * apart: search, friend requests, contacts and group member lists all skip a
 * blocked pair (`hiddenUserIds()`). Losing the contact revokes what they shared,
 * as unfriending does. The blocked person is never told: to them it looks like
 * an unfriend, and the blocker like an account that no longer exists.
 */
@Injectable()
export class BlocksService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly writeLock: DatabaseWriteLockService,
    private readonly live: LiveEventsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The people the user blocked, most recent first. */
  async list(userId: string): Promise<BlockedUser[]> {
    const rows = await this.dataSource.getRepository(UserBlock).find({
      where: { blockerId: userId },
      relations: { blocked: true },
      order: { createdAt: 'DESC', blockedId: 'ASC' },
    });
    return rows.map(toBlockedUser);
  }

  /** Blocking someone already blocked changes nothing and answers the same. */
  async block(userId: string, targetUserId: string): Promise<BlockedUser> {
    if (userId === targetUserId) {
      throw new BadRequestException(
        'You cannot block yourself.',
        errorCode('blocks.cannotBlockYourself'),
      );
    }
    const { block, endedFriendship } = await this.writeLock.runExclusive(() =>
      this.dataSource.transaction(async (manager) => {
        const target = await manager.findOne(User, {
          where: { id: targetUserId },
        });
        if (!target) {
          throw new NotFoundException(
            'User not found.',
            errorCode('friends.userNotFound'),
          );
        }
        const existing = await manager.findOne(UserBlock, {
          where: { blockerId: userId, blockedId: targetUserId },
          relations: { blocked: true },
        });
        if (existing) return { block: existing, endedFriendship: false };

        const { affected } = await manager.delete(Friendship, [
          { requesterId: userId, addresseeId: targetUserId },
          { requesterId: targetUserId, addresseeId: userId },
        ]);
        await manager.insert(UserBlock, {
          blockerId: userId,
          blockedId: targetUserId,
        });
        return {
          block: await manager.findOneOrFail(UserBlock, {
            where: { blockerId: userId, blockedId: targetUserId },
            relations: { blocked: true },
          }),
          endedFriendship: !!affected,
        };
      }),
    );
    // The user's other devices reload their friends and blocked people; the
    // other person only hears of it when a friendship or request ended, as
    // after an unfriend.
    this.live.publish(endedFriendship ? [userId, targetUserId] : [userId], {
      type: 'friends.changed',
    });
    await this.notifications.forgetFriendship(userId, targetUserId);
    return toBlockedUser(block);
  }

  /** Unblocking makes them strangers again: no friendship comes back. */
  async unblock(userId: string, targetUserId: string): Promise<void> {
    const { affected } = await this.writeLock.runExclusive(() =>
      this.dataSource.manager.delete(UserBlock, {
        blockerId: userId,
        blockedId: targetUserId,
      }),
    );
    if (!affected) {
      throw new NotFoundException(
        'This person is not blocked.',
        errorCode('blocks.notBlocked'),
      );
    }
    this.live.publish([userId], { type: 'friends.changed' });
  }
}
