import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  ListEntryChat,
  ListEntryComment as Comment,
  ShareRole,
} from '@plano/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { DatabaseWriteLockService } from '../database/database-write-lock.service';
import { errorCode } from '../errors/error-code';
import { avatarVersion } from '../users/user.mapper';
import type { AddEntryCommentDto } from './dto/entry-chat.dto';
import { ListEntryChatRead } from './entities/list-entry-chat-read.entity';
import { ListEntryComment } from './entities/list-entry-comment.entity';
import { ListEntryFollower } from './entities/list-entry-follower.entity';
import { ListEntry } from './entities/list-entry.entity';
import type { List } from './entities/list.entity';
import { setFollowing } from './entry-followers';
import { ListAccessService } from './list-access.service';
import { ListChangesService } from './list-changes.service';
import { displayName } from './list.mapper';

/**
 * The chat of each list entry. Anyone who can open the list reads and writes in
 * it, viewers included; people take back what they said, the owner anything.
 * Followers of the entry are told of new messages.
 */
@Injectable()
export class ListEntryChatService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly writeLock: DatabaseWriteLockService,
    private readonly access: ListAccessService,
    private readonly changes: ListChangesService,
  ) {}

  /** Oldest message first. Reading the chat records that the user saw it. */
  async chat(
    listId: string,
    entryId: string,
    userId: string,
  ): Promise<ListEntryChat> {
    const manager = this.dataSource.manager;
    await this.access.require(listId, userId, 'read');
    await this.requireEntry(manager, listId, entryId);
    // Moved before the messages are read: one arriving meanwhile stays new next time.
    const readAt = await this.markRead(entryId, userId);
    const [rows, follower] = await Promise.all([
      manager.find(ListEntryComment, {
        where: { entryId },
        relations: { author: true },
        order: { createdAt: 'ASC', id: 'ASC' },
      }),
      manager.findOne(ListEntryFollower, { where: { entryId, userId } }),
    ]);
    return {
      comments: rows.map(toComment),
      following: follower?.following ?? false,
      readAt: readAt?.toISOString() ?? null,
    };
  }

  /** Returns the previous time, null on a first visit. */
  private markRead(entryId: string, userId: string): Promise<Date | null> {
    return this.writeLock.runExclusive(() =>
      this.dataSource.transaction(async (manager) => {
        const previous = await manager.findOne(ListEntryChatRead, {
          where: { entryId, userId },
        });
        // The database clock, as for the messages' createdAt.
        await manager
          .createQueryBuilder()
          .insert()
          .into(ListEntryChatRead)
          .values({ entryId, userId, readAt: () => 'now()' })
          .orUpdate(['readAt'], ['entryId', 'userId'])
          .execute();
        return previous?.readAt ?? null;
      }),
    );
  }

  /** Writing in a chat follows it, even after unfollowing: the user takes part again. */
  async addComment(
    listId: string,
    entryId: string,
    userId: string,
    { body }: AddEntryCommentDto,
  ): Promise<Comment> {
    const commentId = randomUUID();
    const { list, followers } = await this.inTransaction(
      listId,
      userId,
      async (manager, list) => {
        await this.requireEntry(manager, listId, entryId);
        await manager.insert(ListEntryComment, {
          id: commentId,
          entryId,
          authorId: userId,
          body,
        });
        await manager.increment(ListEntry, { id: entryId }, 'commentCount', 1);
        await setFollowing(manager, entryId, userId, true);
        const followers = await manager.find(ListEntryFollower, {
          where: { entryId, following: true },
        });
        return { list, followers: followers.map((row) => row.userId) };
      },
    );
    await this.changes.entryCommented(list, entryId, userId, followers);
    return toComment(
      await this.dataSource.manager.findOneOrFail(ListEntryComment, {
        where: { id: commentId },
        relations: { author: true },
      }),
    );
  }

  async removeComment(
    listId: string,
    entryId: string,
    commentId: string,
    userId: string,
  ): Promise<void> {
    await this.inTransaction(listId, userId, async (manager, _list, role) => {
      await this.requireEntry(manager, listId, entryId);
      const comment = await manager.findOne(ListEntryComment, {
        where: { id: commentId, entryId },
      });
      if (!comment)
        throw new NotFoundException(
          'Comment not found.',
          errorCode('lists.commentNotFound'),
        );
      if (role !== 'owner' && comment.authorId !== userId) {
        throw new ForbiddenException(
          'You can only remove your own comments.',
          errorCode('lists.ownCommentsOnly'),
        );
      }
      await manager.delete(ListEntryComment, { id: comment.id });
      await manager.decrement(ListEntry, { id: entryId }, 'commentCount', 1);
    });
  }

  /** Follows or unfollows the entry's chat, for this user only. */
  async follow(
    listId: string,
    entryId: string,
    userId: string,
    following: boolean,
  ): Promise<void> {
    await this.writeLock.runExclusive(() =>
      this.dataSource.transaction(async (manager) => {
        await this.access.require(listId, userId, 'read', manager);
        await this.requireEntry(manager, listId, entryId);
        await setFollowing(manager, entryId, userId, following);
      }),
    );
  }

  /** The message count shows on the list: everyone with it open reloads it. */
  private async inTransaction<T>(
    listId: string,
    userId: string,
    operation: (
      manager: EntityManager,
      list: List,
      role: ShareRole,
    ) => Promise<T>,
  ): Promise<T> {
    const result = await this.writeLock.runExclusive(() =>
      this.dataSource.transaction(async (manager) => {
        const { list, role } = await this.access.require(
          listId,
          userId,
          'read',
          manager,
        );
        return operation(manager, list, role);
      }),
    );
    await this.changes.changed(listId, userId);
    return result;
  }

  private async requireEntry(
    manager: EntityManager,
    listId: string,
    entryId: string,
  ): Promise<void> {
    const exists = await manager.exists(ListEntry, {
      where: { id: entryId, listId },
    });
    if (!exists)
      throw new NotFoundException(
        'Item not found.',
        errorCode('lists.entryNotFound'),
      );
  }
}

function toComment(row: ListEntryComment): Comment {
  return {
    id: row.id,
    body: row.body,
    author: row.author
      ? {
          id: row.author.id,
          name: displayName(row.author),
          avatarVersion: avatarVersion(row.author),
        }
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}
