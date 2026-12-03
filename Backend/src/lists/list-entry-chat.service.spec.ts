import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ListDetail, ListEntry } from '@plano/common';
import { randomUUID } from 'node:crypto';
import { ListEntryChatRead } from './entities/list-entry-chat-read.entity';
import { ListEntryComment } from './entities/list-entry-comment.entity';
import { ListEntryFollower } from './entities/list-entry-follower.entity';
import {
  createListsTestBed,
  type ListsTestBed,
} from './testing/lists-test-bed';

describe('ListEntryChatService', () => {
  let bed: ListsTestBed;
  let list: ListDetail;
  let sectionId: string;
  let milk: ListEntry;

  beforeEach(async () => {
    bed = await createListsTestBed();
    list = await bed.lists.create(bed.ada, {
      name: 'Courses',
      icon: 'cart',
      color: '#2ecb70',
    });
    sectionId = (
      await bed.content.addSection(list.id, bed.ada, {
        name: 'Frais',
        color: '#23c666',
      })
    ).id;
    milk = await bed.content.addEntry(list.id, sectionId, bed.ada, {
      name: 'Lait',
    });
    // Viewers talk too.
    await bed.lists.addMember(list.id, bed.ada, {
      userId: bed.bob,
      role: 'viewer',
    });
  });

  afterEach(() => bed.destroy());

  const say = (body: string, userId: string, entryId = milk.id) =>
    bed.chat.addComment(list.id, entryId, userId, { body });
  const commentCount = async () =>
    (await bed.lists.findOne(list.id, bed.ada)).sections[0].entries[0]
      .commentCount;
  const chatNews = async (userId: string) =>
    (await bed.notifications.list(userId)).items.filter(
      ({ kind }) => kind === 'list.comment',
    );

  it('keeps the messages oldest first, with their author, and counts them on the entry', async () => {
    await say('Entier ou demi-écrémé ?', bed.bob);
    await say('Demi-écrémé.', bed.ada);

    const chat = await bed.chat.chat(list.id, milk.id, bed.bob);

    expect(chat.comments).toEqual([
      {
        id: expect.any(String) as string,
        body: 'Entier ou demi-écrémé ?',
        author: { id: bed.bob, name: 'Bob Test', avatarVersion: null },
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      },
      expect.objectContaining({
        body: 'Demi-écrémé.',
        author: { id: bed.ada, name: 'Ada Test', avatarVersion: null },
      }),
    ]);
    expect(await commentCount()).toBe(2);
  });

  it('says when the user last opened the chat, and moves it to now', async () => {
    const first = await bed.chat.chat(list.id, milk.id, bed.bob);
    expect(first.readAt).toBeNull();
    await say('Entier ou demi-écrémé ?', bed.ada);

    const second = await bed.chat.chat(list.id, milk.id, bed.bob);

    // The message came after the first visit: the app shows it as new.
    expect(second.readAt).not.toBeNull();
    expect(Date.parse(second.comments[0].createdAt)).toBeGreaterThan(
      Date.parse(second.readAt!),
    );
    const third = await bed.chat.chat(list.id, milk.id, bed.bob);
    expect(Date.parse(third.readAt!)).toBeGreaterThanOrEqual(
      Date.parse(second.comments[0].createdAt),
    );
    // Each person has their own marker.
    expect(
      await bed.dataSource.manager.find(ListEntryChatRead, {
        select: { userId: true },
        order: { userId: 'ASC' },
      }),
    ).toEqual([{ userId: bed.bob }]);
  });

  it('records the visit without following the chat, so being assigned still follows it', async () => {
    await bed.chat.chat(list.id, milk.id, bed.bob);
    expect(
      await bed.dataSource.manager.count(ListEntryFollower, {
        where: { userId: bed.bob },
      }),
    ).toBe(0);

    await bed.content.updateEntry(list.id, milk.id, bed.ada, {
      assignedTo: bed.bob,
    });

    expect((await bed.chat.chat(list.id, milk.id, bed.bob)).following).toBe(
      true,
    );
  });

  it('tells everyone with the list open that it changed, so the count follows', async () => {
    const publish = vi.spyOn(bed.live, 'publish');

    await say('Bonjour', bed.bob);

    expect(publish).toHaveBeenCalledWith(
      expect.arrayContaining([bed.ada, bed.bob]),
      { type: 'list.changed', listId: list.id },
    );
  });

  it('notifies whoever added the entry, never the author of the message', async () => {
    const notify = vi.spyOn(bed.notifications, 'notify');

    await say('Entier ou demi-écrémé ?', bed.bob);

    expect(notify).toHaveBeenCalledTimes(1);
    // The writer is among the followers: notify() leaves the actor out itself.
    const [[recipients, news]] = notify.mock.calls;
    expect([...recipients].sort()).toEqual([bed.ada, bed.bob].sort());
    expect(news).toEqual({
      area: 'lists',
      kind: 'list.comment',
      targetId: list.id,
      title: 'Courses',
      itemId: milk.id,
      actorId: bed.bob,
    });
    expect(await chatNews(bed.ada)).toEqual([
      expect.objectContaining({
        targetId: list.id,
        itemIds: [milk.id],
        title: 'Courses',
        actor: { id: bed.bob, name: 'Bob Test', avatarVersion: null },
        count: 1,
        read: false,
      }),
    ]);
    expect(await chatNews(bed.bob)).toEqual([]);
  });

  it('makes whoever writes follow the chat, so they hear the answer', async () => {
    await say('Entier ou demi-écrémé ?', bed.bob);
    expect((await bed.chat.chat(list.id, milk.id, bed.bob)).following).toBe(
      true,
    );

    await say('Demi-écrémé.', bed.ada);

    expect(await chatNews(bed.bob)).toEqual([
      expect.objectContaining({ itemIds: [milk.id], count: 1 }),
    ]);
  });

  it('groups the messages of one list in one unread notification, naming each entry', async () => {
    const eggs = await bed.content.addEntry(list.id, sectionId, bed.ada, {
      name: 'Œufs',
    });

    await say('Lesquels ?', bed.bob);
    await say('Bio ?', bed.bob, eggs.id);

    expect(await chatNews(bed.ada)).toEqual([
      expect.objectContaining({ count: 2, itemIds: [milk.id, eggs.id] }),
    ]);
  });

  it('makes the person an entry is assigned to follow it', async () => {
    await bed.content.updateEntry(list.id, milk.id, bed.ada, {
      assignedTo: bed.bob,
    });
    expect((await bed.chat.chat(list.id, milk.id, bed.bob)).following).toBe(
      true,
    );

    await say('Pense à vérifier la date.', bed.ada);

    expect(await chatNews(bed.bob)).toHaveLength(1);
  });

  it('stops notifying someone who unfollowed, even once assigned again', async () => {
    await bed.chat.follow(list.id, milk.id, bed.ada, false);
    await bed.content.updateEntry(list.id, milk.id, bed.ada, {
      assignedTo: bed.ada,
    });
    const notify = vi.spyOn(bed.notifications, 'notify');

    await say('Entier ou demi-écrémé ?', bed.bob);

    expect(notify).toHaveBeenCalledWith(
      [bed.bob],
      expect.objectContaining({ kind: 'list.comment' }),
    );
    expect(await chatNews(bed.ada)).toEqual([]);
    expect((await bed.chat.chat(list.id, milk.id, bed.ada)).following).toBe(
      false,
    );
  });

  it('lets anyone who can open the list follow a chat they never wrote in', async () => {
    expect((await bed.chat.chat(list.id, milk.id, bed.bob)).following).toBe(
      false,
    );

    await bed.chat.follow(list.id, milk.id, bed.bob, true);
    await say('Acheté.', bed.ada);

    expect((await bed.chat.chat(list.id, milk.id, bed.bob)).following).toBe(
      true,
    );
    expect(await chatNews(bed.bob)).toHaveLength(1);
  });

  it('never notifies a follower who lost access to the list', async () => {
    await say('Entier ou demi-écrémé ?', bed.bob);
    await bed.lists.removeMember(list.id, bed.bob, bed.ada);

    await say('Demi-écrémé.', bed.ada);

    expect(await chatNews(bed.bob)).toEqual([]);
  });

  it('lets people take back their own messages and the owner remove any', async () => {
    const bobs = await say('Entier ?', bed.bob);
    const adas = await say('Demi-écrémé.', bed.ada);

    await expect(
      bed.chat.removeComment(list.id, milk.id, adas.id, bed.bob),
    ).rejects.toMatchObject({
      constructor: ForbiddenException,
      response: expect.objectContaining({
        errorCode: 'lists.ownCommentsOnly',
      }) as unknown,
    });
    expect(await commentCount()).toBe(2);

    await bed.chat.removeComment(list.id, milk.id, bobs.id, bed.ada);

    expect(
      (await bed.chat.chat(list.id, milk.id, bed.ada)).comments.map(
        ({ id }) => id,
      ),
    ).toEqual([adas.id]);
    expect(await commentCount()).toBe(1);
  });

  it('answers 404 for a message that is not in this chat', async () => {
    const eggs = await bed.content.addEntry(list.id, sectionId, bed.ada, {
      name: 'Œufs',
    });
    const elsewhere = await say('Bio ?', bed.ada, eggs.id);

    await expect(
      bed.chat.removeComment(list.id, milk.id, elsewhere.id, bed.ada),
    ).rejects.toMatchObject({
      constructor: NotFoundException,
      response: expect.objectContaining({
        errorCode: 'lists.commentNotFound',
      }) as unknown,
    });
    await expect(
      bed.chat.removeComment(list.id, milk.id, randomUUID(), bed.ada),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await bed.dataSource.manager.count(ListEntryComment)).toBe(1);
  });

  it('hides the chat from people who cannot open the list, and writes nothing for them', async () => {
    const notify = vi.spyOn(bed.notifications, 'notify');

    await expect(bed.chat.chat(list.id, milk.id, bed.cyd)).rejects.toThrow(
      NotFoundException,
    );
    await expect(say('Coucou', bed.cyd)).rejects.toMatchObject({
      response: expect.objectContaining({
        errorCode: 'lists.notFound',
      }) as unknown,
    });
    await expect(
      bed.chat.follow(list.id, milk.id, bed.cyd, true),
    ).rejects.toThrow(NotFoundException);

    expect(notify).not.toHaveBeenCalled();
    expect(await bed.dataSource.manager.count(ListEntryComment)).toBe(0);
    expect(
      await bed.dataSource.manager.count(ListEntryFollower, {
        where: { userId: bed.cyd },
      }),
    ).toBe(0);
    expect(
      await bed.dataSource.manager.count(ListEntryChatRead, {
        where: { userId: bed.cyd },
      }),
    ).toBe(0);
  });

  it('answers 404 for an entry of another list', async () => {
    const other = await bed.lists.create(bed.ada, {
      name: 'Maison',
      icon: 'home',
      color: '#2ecb70',
    });

    await expect(
      bed.chat.addComment(other.id, milk.id, bed.ada, { body: 'Ici ?' }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        errorCode: 'lists.entryNotFound',
      }) as unknown,
    });
    expect(await bed.dataSource.manager.count(ListEntryComment)).toBe(0);
  });

  it('deletes the chat, its followers and readers with the entry', async () => {
    await say('Entier ?', bed.bob);
    await bed.chat.chat(list.id, milk.id, bed.ada);

    await bed.content.removeEntry(list.id, milk.id, bed.ada);

    expect(await bed.dataSource.manager.count(ListEntryComment)).toBe(0);
    expect(await bed.dataSource.manager.count(ListEntryFollower)).toBe(0);
    expect(await bed.dataSource.manager.count(ListEntryChatRead)).toBe(0);
  });
});
