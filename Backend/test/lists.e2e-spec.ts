import type {
  HomeList,
  ListDetail,
  ListEntry,
  ListEntryChat,
  ListEntryComment,
  ListSection,
  NotificationsResponse,
  ListSettings,
  ListSummary,
} from '@plano/common';
import request from 'supertest';
import {
  type RegisteredUser,
  type TestApp,
  createTestApp,
  registerUser,
} from './e2e-helpers';
import type { GroupDetails } from './../src/groups/group.types';

describe('Lists API (e2e)', () => {
  let testApp: TestApp;
  let ada: RegisteredUser;
  let bob: RegisteredUser;
  let list: ListDetail;

  const http = () => request(testApp.app.getHttpServer());

  beforeEach(async () => {
    testApp = await createTestApp();
    ada = await registerUser(testApp.app, 'ada');
    bob = await registerUser(testApp.app, 'bob');
    const group = await http()
      .post('/api/v1/groups')
      .set('Cookie', ada.cookie)
      .send({ name: 'Famille' })
      .expect(201);
    await http()
      .post('/api/v1/groups/join')
      .set('Cookie', bob.cookie)
      .send({ inviteCode: (group.body as GroupDetails).inviteCode })
      .expect(201);

    list = (
      await http()
        .post('/api/v1/lists')
        .set('Cookie', ada.cookie)
        .send({ name: '  Courses  ', icon: 'cart', color: '#2ecb70' })
        .expect(201)
    ).body as ListDetail;
  });

  afterEach(() => testApp.close());

  it('requires a session', async () => {
    for (const path of ['/api/v1/lists', '/api/v1/settings/lists']) {
      const response = await http().get(path).expect(401);
      expect(response.body).toMatchObject({ statusCode: 401 });
    }
  });

  it('creates a trimmed list and rejects invalid or unexpected fields', async () => {
    expect(list).toMatchObject({
      name: 'Courses',
      role: 'owner',
      sections: [],
    });

    for (const body of [
      { name: 'X', icon: 'rocket', color: '#2ecb70' },
      { name: 'X', icon: 'cart', color: 'green' },
      { name: '   ', icon: 'cart', color: '#2ecb70' },
      { name: 'X', icon: 'cart', color: '#2ecb70', ownerId: bob.user.id },
    ]) {
      await http()
        .post('/api/v1/lists')
        .set('Cookie', ada.cookie)
        .send(body)
        .expect(400);
    }
    await http()
      .get('/api/v1/lists/not-a-uuid')
      .set('Cookie', ada.cookie)
      .expect(400);
  });

  it('takes any icon of the catalog, at creation and when edited', async () => {
    const created = await http()
      .post('/api/v1/lists')
      .set('Cookie', ada.cookie)
      .send({ name: 'Voyage', icon: 'plane', color: '#2ecb70' })
      .expect(201);
    expect(created.body).toMatchObject({ icon: 'plane' });

    const edited = await http()
      .patch(`/api/v1/lists/${(created.body as { id: string }).id}`)
      .set('Cookie', ada.cookie)
      .send({ icon: 'paw' })
      .expect(200);
    expect(edited.body).toMatchObject({ icon: 'paw' });

    const refused = await http()
      .patch(`/api/v1/lists/${(created.body as { id: string }).id}`)
      .set('Cookie', ada.cookie)
      .send({ icon: 'rocket' })
      .expect(400);
    expect(refused.body).toMatchObject({ statusCode: 400 });
  });

  it('edits content, shares it in the group and enforces roles', async () => {
    const section = (
      await http()
        .post(`/api/v1/lists/${list.id}/sections`)
        .set('Cookie', ada.cookie)
        .send({ name: 'Frais', color: '#23c666' })
        .expect(201)
    ).body as ListSection;
    const addEntry = async (name: string) =>
      (
        await http()
          .post(`/api/v1/lists/${list.id}/sections/${section.id}/entries`)
          .set('Cookie', ada.cookie)
          .send({ name })
          .expect(201)
      ).body as ListEntry;
    const milk = await addEntry('Lait');
    const eggs = await addEntry('Œufs');

    await http()
      .patch(`/api/v1/lists/${list.id}/entries/${milk.id}`)
      .set('Cookie', ada.cookie)
      .send({ done: true, reminder: '2026-10-15T18:00' })
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({
          done: true,
          reminder: '2026-10-15T18:00',
          addedBy: 'Ada Doe',
        });
      });
    await http()
      .patch(`/api/v1/lists/${list.id}/entries/${milk.id}`)
      .set('Cookie', ada.cookie)
      .send({ done: null })
      .expect(400);
    await http()
      .put(`/api/v1/lists/${list.id}/sections/${section.id}/order`)
      .set('Cookie', ada.cookie)
      .send({ entryIds: [eggs.id, milk.id] })
      .expect(204);

    // Not shared yet: invisible to Bob.
    await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .expect(404);

    await http()
      .post(`/api/v1/lists/${list.id}/members`)
      .set('Cookie', ada.cookie)
      .send({ userId: bob.user.id, role: 'viewer' })
      .expect(201)
      .expect((response) => {
        expect(response.body).toEqual({
          id: bob.user.id,
          name: 'Bob Doe',
          avatarVersion: null,
          role: 'viewer',
        });
      });

    const shared = (
      await http()
        .get(`/api/v1/lists/${list.id}`)
        .set('Cookie', bob.cookie)
        .expect(200)
    ).body as ListDetail;
    expect(shared).toMatchObject({
      ownership: 'shared',
      role: 'viewer',
      completed: 1,
      total: 2,
      memberCount: 2,
    });
    expect(shared.sections[0].entries.map(({ name }) => name)).toEqual([
      'Œufs',
      'Lait',
    ]);

    await http()
      .post(`/api/v1/lists/${list.id}/sections/${section.id}/entries`)
      .set('Cookie', bob.cookie)
      .send({ name: 'Pain' })
      .expect(403)
      .expect((response) => {
        expect(response.body).toMatchObject({
          statusCode: 403,
          errorCode: 'lists.viewOnly',
        });
      });
    await http()
      .patch(`/api/v1/lists/${list.id}/members/${bob.user.id}`)
      .set('Cookie', ada.cookie)
      .send({ role: 'editor' })
      .expect(200);
    await http()
      .post(`/api/v1/lists/${list.id}/sections/${section.id}/entries`)
      .set('Cookie', bob.cookie)
      .send({ name: 'Pain' })
      .expect(201);
    await http()
      .patch(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .send({ name: 'X' })
      .expect(403);

    const reminders = await http()
      .get('/api/v1/lists/reminders')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect(reminders.body).toEqual([
      expect.objectContaining({ entryId: milk.id, listName: 'Courses' }),
    ]);

    const bobLists = await http()
      .get('/api/v1/lists')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect((bobLists.body as ListSummary[]).map(({ id }) => id)).toEqual([
      list.id,
    ]);

    await http()
      .delete(`/api/v1/lists/${list.id}/members`)
      .set('Cookie', ada.cookie)
      .expect(204);
    await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .expect(404);
  });

  it('renames and deletes a section with its entries', async () => {
    const sectionUrl = async (name: string) => {
      const section = (
        await http()
          .post(`/api/v1/lists/${list.id}/sections`)
          .set('Cookie', ada.cookie)
          .send({ name, color: '#23c666' })
          .expect(201)
      ).body as ListSection;
      return `/api/v1/lists/${list.id}/sections/${section.id}`;
    };
    const fresh = await sectionUrl('Frais');
    const pantry = await sectionUrl('Épicerie');
    await http()
      .post(`${fresh}/entries`)
      .set('Cookie', ada.cookie)
      .send({ name: 'Lait' })
      .expect(201);

    await http()
      .patch(fresh)
      .set('Cookie', ada.cookie)
      .send({ name: '   ' })
      .expect(400);
    // Not a colour, a null, or a field sections do not have.
    for (const body of [
      { name: '  Produits frais  ', color: 'red' },
      { color: null },
      { name: null },
      { name: 'Produits frais', position: 3 },
    ]) {
      const refused = await http()
        .patch(fresh)
        .set('Cookie', ada.cookie)
        .send(body)
        .expect(400);
      expect(refused.body).toMatchObject({ statusCode: 400 });
    }
    await http()
      .patch(fresh)
      .set('Cookie', ada.cookie)
      .send({ name: '  Produits frais  ' })
      .expect(204);
    // The colour alone: the name stays.
    await http()
      .patch(fresh)
      .set('Cookie', ada.cookie)
      .send({ color: '#3264ed' })
      .expect(204);
    const sectionId = (url: string) => url.split('/').pop() as string;
    await http()
      .put(`/api/v1/lists/${list.id}/sections/order`)
      .set('Cookie', ada.cookie)
      .send({ sectionIds: [sectionId(pantry), sectionId(fresh)] })
      .expect(204);
    await http()
      .put(`/api/v1/lists/${list.id}/sections/order`)
      .set('Cookie', ada.cookie)
      .send({ sectionIds: ['not-a-uuid'] })
      .expect(400);
    await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', ada.cookie)
      .expect(200)
      .expect((response) => {
        expect(
          (response.body as ListDetail).sections.map(({ name, color }) => [
            name,
            color,
          ]),
        ).toEqual([
          ['Épicerie', '#23c666'],
          ['Produits frais', '#3264ed'],
        ]);
      });

    await http().delete(pantry).set('Cookie', ada.cookie).expect(204);
    await http().delete(pantry).set('Cookie', ada.cookie).expect(404);

    const detail = (
      await http()
        .get(`/api/v1/lists/${list.id}`)
        .set('Cookie', ada.cookie)
        .expect(200)
    ).body as ListDetail;
    expect(
      detail.sections.map(({ name, entries }) => ({
        name,
        entries: entries.map((entry) => entry.name),
      })),
    ).toEqual([{ name: 'Produits frais', entries: ['Lait'] }]);

    await http().delete(fresh).set('Cookie', ada.cookie).expect(204);
    await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', ada.cookie)
      .expect(200)
      .expect((response) => {
        expect((response.body as ListDetail).sections).toEqual([]);
      });
  });

  it('deletes a list for its owner only', async () => {
    await http()
      .delete(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .expect(404);
    await http()
      .delete(`/api/v1/lists/${list.id}`)
      .set('Cookie', ada.cookie)
      .expect(204);
    const deleted = await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', ada.cookie)
      .expect(404);
    expect(deleted.body).toMatchObject({ statusCode: 404 });
  });

  it('orders lists and pins them to the home page per user', async () => {
    const maison = (
      await http()
        .post('/api/v1/lists')
        .set('Cookie', ada.cookie)
        .send({ name: 'Maison', icon: 'home', color: '#3264ed' })
        .expect(201)
    ).body as ListDetail;
    const names = async () =>
      (
        (
          await http()
            .get('/api/v1/lists')
            .set('Cookie', ada.cookie)
            .expect(200)
        ).body as ListSummary[]
      ).map(({ name, onHome }) => ({ name, onHome }));

    await http()
      .put('/api/v1/lists/order')
      .set('Cookie', ada.cookie)
      .send({ listIds: [maison.id, list.id] })
      .expect(204);
    await http()
      .patch(`/api/v1/lists/${list.id}/preferences`)
      .set('Cookie', ada.cookie)
      .send({ onHome: true })
      .expect(204);

    await expect(names()).resolves.toEqual([
      { name: 'Maison', onHome: false },
      { name: 'Courses', onHome: true },
    ]);
    const home = (
      await http()
        .get('/api/v1/lists/home')
        .set('Cookie', ada.cookie)
        .expect(200)
    ).body as HomeList[];
    expect(home).toEqual([
      expect.objectContaining({ id: list.id, name: 'Courses', entries: [] }),
    ]);
    // Bob's home is his own, and he cannot arrange a list he cannot open.
    await http()
      .get('/api/v1/lists/home')
      .set('Cookie', bob.cookie)
      .expect(200)
      .expect([]);
    await http()
      .put('/api/v1/lists/order')
      .set('Cookie', bob.cookie)
      .send({ listIds: [list.id] })
      .expect(404);
    await http()
      .patch(`/api/v1/lists/${list.id}/preferences`)
      .set('Cookie', bob.cookie)
      .send({ onHome: true })
      .expect(404);

    // Malformed bodies.
    for (const body of [
      { listIds: [list.id, list.id] },
      { listIds: ['not-a-uuid'] },
      { listIds: 'nope' },
    ]) {
      await http()
        .put('/api/v1/lists/order')
        .set('Cookie', ada.cookie)
        .send(body)
        .expect(400);
    }
    await http()
      .patch(`/api/v1/lists/${list.id}/preferences`)
      .set('Cookie', ada.cookie)
      .send({ onHome: 'yes' })
      .expect(400);
    await http().get('/api/v1/lists/home').expect(401);
  });

  it('lets the owner choose that checking an item deletes it', async () => {
    const updated = (
      await http()
        .patch(`/api/v1/lists/${list.id}`)
        .set('Cookie', ada.cookie)
        .send({ removeChecked: true })
        .expect(200)
    ).body as ListDetail;
    expect(updated.removeChecked).toBe(true);
    await http()
      .patch(`/api/v1/lists/${list.id}`)
      .set('Cookie', ada.cookie)
      .send({ removeChecked: 'yes' })
      .expect(400);
    const summaries = (
      await http().get('/api/v1/lists').set('Cookie', ada.cookie).expect(200)
    ).body as ListSummary[];
    expect(summaries[0].removeChecked).toBe(true);
  });

  it('stores list settings per user', async () => {
    await http()
      .patch('/api/v1/settings/lists')
      .set('Cookie', ada.cookie)
      .send({ defaultView: 'grid', defaultReminder: '25:00' })
      .expect(400);
    await http()
      .patch('/api/v1/settings/lists')
      .set('Cookie', ada.cookie)
      .send({ defaultView: 'grid' })
      .expect(200);

    const settings = await http()
      .get('/api/v1/settings/lists')
      .set('Cookie', ada.cookie)
      .expect(200);
    expect((settings.body as ListSettings).defaultView).toBe('grid');
    const others = await http()
      .get('/api/v1/settings/lists')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect((others.body as ListSettings).defaultView).toBe('list');
  });

  describe('entry chat', () => {
    let entry: ListEntry;
    const chatPath = () =>
      `/api/v1/lists/${list.id}/entries/${entry.id}/comments`;

    beforeEach(async () => {
      const section = (
        await http()
          .post(`/api/v1/lists/${list.id}/sections`)
          .set('Cookie', ada.cookie)
          .send({ name: 'Frais', color: '#23c666' })
          .expect(201)
      ).body as ListSection;
      entry = (
        await http()
          .post(`/api/v1/lists/${list.id}/sections/${section.id}/entries`)
          .set('Cookie', ada.cookie)
          .send({ name: 'Lait' })
          .expect(201)
      ).body as ListEntry;
      await http()
        .post(`/api/v1/lists/${list.id}/members`)
        .set('Cookie', ada.cookie)
        .send({ userId: bob.user.id, role: 'viewer' })
        .expect(201);
    });

    const adaChatNews = async () =>
      (
        (
          await http()
            .get('/api/v1/notifications')
            .set('Cookie', ada.cookie)
            .expect(200)
        ).body as NotificationsResponse
      ).items.filter(({ kind }) => kind === 'list.comment');

    it('lets a viewer write a trimmed message that notifies whoever added the entry', async () => {
      const sent = await http()
        .post(chatPath())
        .set('Cookie', bob.cookie)
        .send({ body: '  Entier ou demi-écrémé ?  ' })
        .expect(201);
      expect(sent.body).toMatchObject({
        body: 'Entier ou demi-écrémé ?',
        author: { id: bob.user.id },
      });

      const chat = await http()
        .get(chatPath())
        .set('Cookie', bob.cookie)
        .expect(200);
      expect(chat.body as ListEntryChat).toEqual({
        comments: [sent.body as ListEntryComment],
        following: true,
        // Bob never opened it before: his own message is never shown as new anyway.
        readAt: null,
      });
      expect(await adaChatNews()).toEqual([
        expect.objectContaining({ targetId: list.id, itemIds: [entry.id] }),
      ]);
      const detail = await http()
        .get(`/api/v1/lists/${list.id}`)
        .set('Cookie', ada.cookie)
        .expect(200);
      expect((detail.body as ListDetail).sections[0].entries[0]).toMatchObject({
        commentCount: 1,
      });
    });

    it('stops notifying a user who unfollowed the chat', async () => {
      await http()
        .put(`/api/v1/lists/${list.id}/entries/${entry.id}/following`)
        .set('Cookie', ada.cookie)
        .send({ following: false })
        .expect(204);

      await http()
        .post(chatPath())
        .set('Cookie', bob.cookie)
        .send({ body: 'Acheté' })
        .expect(201);

      expect(await adaChatNews()).toEqual([]);
      const chat = await http()
        .get(chatPath())
        .set('Cookie', ada.cookie)
        .expect(200);
      expect((chat.body as ListEntryChat).following).toBe(false);
    });

    it('rejects blank, long or unexpected messages and keeps the chat empty', async () => {
      for (const body of [
        { body: '   ' },
        { body: 'x'.repeat(1001) },
        { body: 'Salut', authorId: ada.user.id },
        {},
      ]) {
        const response = await http()
          .post(chatPath())
          .set('Cookie', bob.cookie)
          .send(body)
          .expect(400);
        expect(response.body).toMatchObject({ statusCode: 400 });
      }
      await http()
        .put(`/api/v1/lists/${list.id}/entries/${entry.id}/following`)
        .set('Cookie', bob.cookie)
        .send({ following: 'yes' })
        .expect(400);

      const chat = await http()
        .get(chatPath())
        .set('Cookie', bob.cookie)
        .expect(200);
      expect((chat.body as ListEntryChat).comments).toEqual([]);
    });

    it('refuses to remove a message of someone else, unless asked by the owner', async () => {
      const adas = (
        await http()
          .post(chatPath())
          .set('Cookie', ada.cookie)
          .send({ body: 'Demi-écrémé.' })
          .expect(201)
      ).body as ListEntryComment;

      const refused = await http()
        .delete(`${chatPath()}/${adas.id}`)
        .set('Cookie', bob.cookie)
        .expect(403);
      expect(refused.body).toMatchObject({
        errorCode: 'lists.ownCommentsOnly',
      });

      await http()
        .delete(`${chatPath()}/${adas.id}`)
        .set('Cookie', ada.cookie)
        .expect(204);
      const chat = await http()
        .get(chatPath())
        .set('Cookie', ada.cookie)
        .expect(200);
      expect((chat.body as ListEntryChat).comments).toEqual([]);
    });

    it('hides the chat from someone the list is not shared with', async () => {
      const cyd = await registerUser(testApp.app, 'cyd');

      const response = await http()
        .get(chatPath())
        .set('Cookie', cyd.cookie)
        .expect(404);
      expect(response.body).toMatchObject({ errorCode: 'lists.notFound' });
    });
  });
});
