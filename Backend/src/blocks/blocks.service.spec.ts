import type { MockInstance } from 'vitest';
import {
  BadRequestException,
  NotFoundException,
  type HttpException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { DatabaseWriteLockService } from '../database/database-write-lock.service';
import { MIGRATIONS } from '../database/migrations';
import {
  createTestDatabase,
  ENTITIES,
  type TestDatabase,
} from '../database/testing/test-database';
import { ContactsService } from '../friends/contacts.service';
import { FriendsService } from '../friends/friends.service';
import { Friendship } from '../friends/friendship.entity';
import { GroupMembership } from '../groups/group-membership.entity';
import { Group } from '../groups/group.entity';
import { GroupsService } from '../groups/groups.service';
import { LiveEventsService } from '../live/live-events.service';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/user.entity';
import { BlocksService } from './blocks.service';
import { UserBlock } from './user-block.entity';

/** The `errorCode` an API error carries in its body. */
function codeOf(error: unknown): string | undefined {
  const body = (error as HttpException).getResponse() as {
    errorCode?: string;
  };
  return body.errorCode;
}

/** Real services on a fresh database: blocks, friends, groups and contacts together. */
describe('BlocksService', () => {
  let database: TestDatabase;
  let dataSource: DataSource;
  let live: LiveEventsService;
  let publish: MockInstance<LiveEventsService['publish']>;
  let notifications: NotificationsService;
  let forgetFriendship: MockInstance<NotificationsService['forgetFriendship']>;
  let blocks: BlocksService;
  let friends: FriendsService;
  let groups: GroupsService;
  let contacts: ContactsService;
  let ada: string;
  let bob: string;
  let cyd: string;

  /** Live events about friends, without the bell's own `notifications.changed`. */
  const friendEvents = () =>
    publish.mock.calls.filter(
      ([, event]) => event.type !== 'notifications.changed',
    );
  const friendIds = async (userId: string) =>
    (await friends.listFriends(userId)).map(({ id }) => id);
  const contactIds = async (userId: string) =>
    (await contacts.findAll(userId)).map(({ id }) => id);
  const searchIds = async (userId: string, query: string) =>
    (await friends.search(userId, query)).map(({ id }) => id);
  const friendNews = async (userId: string) =>
    (await notifications.list(userId)).items.map(({ kind, targetId }) => ({
      kind,
      targetId,
    }));

  async function insertUser(username: string): Promise<string> {
    const id = randomUUID();
    await dataSource.manager.insert(User, {
      id,
      firstName: username[0].toUpperCase() + username.slice(1),
      lastName: 'Test',
      username,
      normalizedUsername: username,
      email: `${username}@example.com`,
      normalizedEmail: `${username}@example.com`,
    });
    return id;
  }

  async function insertGroup(memberIds: string[]): Promise<string> {
    const groupId = randomUUID();
    await dataSource.manager.insert(Group, {
      id: groupId,
      name: 'Climbing',
      inviteCode: randomUUID().slice(0, 8).toUpperCase(),
      createdByUserId: memberIds[0],
    });
    await dataSource.manager.insert(
      GroupMembership,
      memberIds.map((userId, index) => ({
        id: randomUUID(),
        userId,
        groupId,
        role: index === 0 ? ('owner' as const) : ('member' as const),
      })),
    );
    return groupId;
  }

  async function makeFriends(userId: string, otherId: string): Promise<void> {
    await friends.sendRequest(userId, otherId);
    const { incoming } = await friends.listRequests(otherId);
    await friends.accept(
      otherId,
      incoming.find(({ user }) => user.id === userId)!.id,
    );
  }

  beforeEach(async () => {
    database = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: database.url,
      entities: ENTITIES,
      migrations: MIGRATIONS,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();
    const writeLock = new DatabaseWriteLockService();
    live = new LiveEventsService();
    publish = vi.spyOn(live, 'publish');
    notifications = new NotificationsService(dataSource, writeLock, live);
    forgetFriendship = vi.spyOn(notifications, 'forgetFriendship');
    blocks = new BlocksService(dataSource, writeLock, live, notifications);
    friends = new FriendsService(dataSource, writeLock, live, notifications);
    groups = new GroupsService(
      dataSource.getRepository(GroupMembership),
      dataSource,
      writeLock,
    );
    contacts = new ContactsService(groups, friends);
    [ada, bob, cyd] = [
      await insertUser('ada'),
      await insertUser('bob'),
      await insertUser('cyd'),
    ];
  });

  afterEach(async () => {
    await dataSource.destroy();
    await database.drop();
  });

  describe('block', () => {
    it('ends a friendship for both, clears their friend news and tells both apps', async () => {
      await makeFriends(ada, bob);
      await makeFriends(ada, cyd);
      publish.mockClear();

      const before = Date.now();
      const blocked = await blocks.block(ada, bob);

      const { blockedAt, ...person } = blocked;
      expect(person).toEqual({
        id: bob,
        username: 'bob',
        firstName: 'Bob',
        lastName: 'Test',
        avatarVersion: null,
      });
      // The database clock stamps it: allow it a second of drift either way.
      expect(Math.abs(Date.parse(blockedAt) - before)).toBeLessThan(1000);
      expect(await friendIds(ada)).toEqual([cyd]);
      expect(await friendIds(bob)).toEqual([]);
      expect(await friendNews(bob)).toEqual([]);
      expect(await friendNews(ada)).toEqual([
        { kind: 'friend.accepted', targetId: cyd },
      ]);
      expect(forgetFriendship).toHaveBeenCalledExactlyOnceWith(ada, bob);
      expect(friendEvents()).toEqual([
        [[ada, bob], { type: 'friends.changed' }],
      ]);
      expect(await blocks.list(ada)).toEqual([blocked]);
      expect(await blocks.list(bob)).toEqual([]);
    });

    it('drops a pending request whichever way it was sent', async () => {
      await friends.sendRequest(bob, ada);
      await friends.sendRequest(ada, cyd);

      await blocks.block(ada, bob);
      await blocks.block(cyd, ada);

      expect(await dataSource.manager.count(Friendship)).toBe(0);
      expect(await friends.listRequests(ada)).toEqual({
        incoming: [],
        outgoing: [],
      });
      expect(await friendNews(ada)).toEqual([]);
      expect(await friendNews(cyd)).toEqual([]);
    });

    it('only tells the blocker apps when there was nothing between them', async () => {
      await blocks.block(ada, bob);

      expect(friendEvents()).toEqual([[[ada], { type: 'friends.changed' }]]);
    });

    it('answers the same block again without a second row', async () => {
      const first = await blocks.block(ada, bob);

      await expect(blocks.block(ada, bob)).resolves.toEqual(first);
      expect(await dataSource.manager.count(UserBlock)).toBe(1);
    });

    it('lets each side block the other, newest first in their own list', async () => {
      await blocks.block(ada, bob);
      await blocks.block(bob, ada);
      await blocks.block(ada, cyd);

      expect((await blocks.list(ada)).map(({ id }) => id)).toEqual([cyd, bob]);
      expect((await blocks.list(bob)).map(({ id }) => id)).toEqual([ada]);
    });

    it('refuses yourself and unknown people, changing and publishing nothing', async () => {
      await makeFriends(ada, bob);
      publish.mockClear();
      forgetFriendship.mockClear();

      const self = await blocks
        .block(ada, ada)
        .catch((error: unknown) => error);
      const unknown = await blocks
        .block(ada, randomUUID())
        .catch((error: unknown) => error);

      expect(self).toBeInstanceOf(BadRequestException);
      expect(codeOf(self)).toBe('blocks.cannotBlockYourself');
      expect(unknown).toBeInstanceOf(NotFoundException);
      expect(codeOf(unknown)).toBe('friends.userNotFound');
      expect(await dataSource.manager.count(UserBlock)).toBe(0);
      expect(await friendIds(ada)).toEqual([bob]);
      expect(publish).not.toHaveBeenCalled();
      expect(forgetFriendship).not.toHaveBeenCalled();
    });

    it('is undone when its user is deleted', async () => {
      await blocks.block(ada, bob);
      await blocks.block(cyd, ada);

      await dataSource.manager.delete(User, { id: ada });

      expect(await dataSource.manager.count(UserBlock)).toBe(0);
    });
  });

  describe('while blocked', () => {
    it('hides each from the other in search, both ways, but not from others', async () => {
      await blocks.block(ada, bob);

      expect(await searchIds(ada, 'bo')).toEqual([]);
      expect(await searchIds(bob, 'ad')).toEqual([]);
      expect(await searchIds(cyd, 'bo')).toEqual([bob]);
      expect(await searchIds(cyd, 'ad')).toEqual([ada]);
    });

    it('answers a friend request either way as a missing account, telling nobody', async () => {
      await blocks.block(ada, bob);
      publish.mockClear();

      for (const [from, to] of [
        [bob, ada],
        [ada, bob],
      ]) {
        const error = await friends
          .sendRequest(from, to)
          .catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(NotFoundException);
        expect(codeOf(error)).toBe('friends.userNotFound');
      }
      expect(await dataSource.manager.count(Friendship)).toBe(0);
      expect(await friendNews(ada)).toEqual([]);
      expect(await friendNews(bob)).toEqual([]);
      expect(publish).not.toHaveBeenCalled();
    });

    it('keeps both in a shared group, hidden from each other and visible to others', async () => {
      const groupId = await insertGroup([ada, bob, cyd]);
      await blocks.block(bob, ada);

      // Inserted together, the members share a join date: compare them sorted.
      const sorted = (ids: string[]) => [...ids].sort();
      const memberIds = async (userId: string) =>
        sorted(
          (await groups.findOneForUser(userId, groupId)).members.map(
            ({ id }) => id,
          ),
        );
      expect(await memberIds(ada)).toEqual(sorted([ada, cyd]));
      expect(await memberIds(bob)).toEqual(sorted([bob, cyd]));
      expect(await memberIds(cyd)).toEqual(sorted([ada, bob, cyd]));
      expect(
        sorted(
          (await groups.findAllForUser(ada))[0].members.map(({ id }) => id),
        ),
      ).toEqual(sorted([ada, cyd]));
      expect(
        await dataSource.manager.count(GroupMembership, { where: { groupId } }),
      ).toBe(3);
    });

    it('makes group mates stop being contacts, so what they shared is revoked', async () => {
      await insertGroup([ada, bob, cyd]);
      await blocks.block(ada, bob);

      expect(await contactIds(ada)).toEqual([cyd]);
      expect(await contactIds(bob)).toEqual([cyd]);
      expect(await contacts.areContacts(bob, ada)).toBe(false);
      expect([...(await contacts.contactIds(ada))]).toEqual([cyd]);
      expect([...(await contacts.contactIds(cyd))].sort()).toEqual(
        [ada, bob].sort(),
      );
    });
  });

  describe('unblock', () => {
    it('makes them group mates again, without bringing a friendship back', async () => {
      await insertGroup([ada, bob]);
      await makeFriends(ada, bob);
      await blocks.block(ada, bob);
      publish.mockClear();

      await blocks.unblock(ada, bob);

      expect(await blocks.list(ada)).toEqual([]);
      expect(await contactIds(ada)).toEqual([bob]);
      expect((await contacts.findAll(ada))[0].friend).toBe(false);
      expect(await searchIds(bob, 'ad')).toEqual([ada]);
      expect(friendEvents()).toEqual([[[ada], { type: 'friends.changed' }]]);
    });

    it('leaves the other side block in place', async () => {
      await blocks.block(ada, bob);
      await blocks.block(bob, ada);

      await blocks.unblock(ada, bob);

      expect(await searchIds(ada, 'bo')).toEqual([]);
      expect(await blocks.list(bob)).toHaveLength(1);
    });

    it('refuses a block that does not exist, the other side one included', async () => {
      await blocks.block(ada, bob);
      publish.mockClear();

      for (const [userId, otherId] of [
        [bob, ada],
        [ada, cyd],
      ]) {
        const error = await blocks
          .unblock(userId, otherId)
          .catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(NotFoundException);
        expect(codeOf(error)).toBe('blocks.notBlocked');
      }
      expect(await blocks.list(ada)).toHaveLength(1);
      expect(publish).not.toHaveBeenCalled();
    });
  });
});
