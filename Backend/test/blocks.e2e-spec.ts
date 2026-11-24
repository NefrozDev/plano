import request from 'supertest';
import type {
  BlockedUser,
  Contact,
  ListDetail,
  SaveAgendaEventRequest,
  UserSearchResult,
} from '@plano/common';
import type { GroupDetails } from './../src/groups/group.types';
import {
  type RegisteredUser,
  type TestApp,
  createTestApp,
  registerUser,
} from './e2e-helpers';

describe('Blocking people (e2e)', () => {
  let testApp: TestApp;
  let ada: RegisteredUser;
  let bob: RegisteredUser;
  let cyd: RegisteredUser;

  const http = () => request(testApp.app.getHttpServer());
  const event: SaveAgendaEventRequest = {
    title: 'Escalade',
    calendarId: 'perso',
    allDay: false,
    start: '2026-11-10T18:00',
    end: '2026-11-10T20:00',
    location: '',
    description: '',
    participantIds: [],
    recurrence: 'none',
    reminderMinutes: null,
    color: null,
    conferenceUrl: '',
    attachments: [],
    notes: '',
    availability: 'busy',
    visibility: 'default',
  };

  beforeEach(async () => {
    testApp = await createTestApp();
    ada = await registerUser(testApp.app, 'ada');
    bob = await registerUser(testApp.app, 'bob');
    cyd = await registerUser(testApp.app, 'cyd');
  });

  afterEach(() => testApp.close());

  /** Ada's group, which Bob and Cyd join. */
  async function sharedGroup(): Promise<GroupDetails> {
    const group = (
      await http()
        .post('/api/v1/groups')
        .set('Cookie', ada.cookie)
        .send({ name: 'Grimpe' })
        .expect(201)
    ).body as GroupDetails;
    for (const member of [bob, cyd]) {
      await http()
        .post('/api/v1/groups/join')
        .set('Cookie', member.cookie)
        .send({ inviteCode: group.inviteCode })
        .expect(201);
    }
    return group;
  }

  const contactIds = async (user: RegisteredUser) =>
    (
      (
        await http()
          .get('/api/v1/contacts')
          .set('Cookie', user.cookie)
          .expect(200)
      ).body as Contact[]
    ).map(({ id }) => id);

  it('requires a session and a user id', async () => {
    for (const [method, path] of [
      ['get', '/api/v1/blocks'],
      ['put', `/api/v1/blocks/${bob.user.id}`],
      ['delete', `/api/v1/blocks/${bob.user.id}`],
    ] as const) {
      const response = await http()[method](path).expect(401);
      expect(response.body).toMatchObject({ statusCode: 401 });
    }
    const response = await http()
      .put('/api/v1/blocks/not-a-uuid')
      .set('Cookie', ada.cookie)
      .expect(400);
    expect(response.body).toMatchObject({ statusCode: 400 });
  });

  it('refuses blocking yourself, and unblocking someone not blocked', async () => {
    const self = await http()
      .put(`/api/v1/blocks/${ada.user.id}`)
      .set('Cookie', ada.cookie)
      .expect(400);
    expect(self.body).toMatchObject({
      errorCode: 'blocks.cannotBlockYourself',
    });
    const notBlocked = await http()
      .delete(`/api/v1/blocks/${bob.user.id}`)
      .set('Cookie', ada.cookie)
      .expect(404);
    expect(notBlocked.body).toMatchObject({ errorCode: 'blocks.notBlocked' });
  });

  it('keeps blocked group mates apart and revokes what they shared, until unblocked', async () => {
    const group = await sharedGroup();
    const list = (
      await http()
        .post('/api/v1/lists')
        .set('Cookie', ada.cookie)
        .send({ name: 'Matériel', icon: 'cart', color: '#2ecb70' })
        .expect(201)
    ).body as ListDetail;
    await http()
      .post(`/api/v1/lists/${list.id}/members`)
      .set('Cookie', ada.cookie)
      .send({ userId: bob.user.id, role: 'editor' })
      .expect(201);
    await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .expect(200);

    // Bob blocks Ada: Ada is never told.
    const blocked = (
      await http()
        .put(`/api/v1/blocks/${ada.user.id}`)
        .set('Cookie', bob.cookie)
        .expect(200)
    ).body as BlockedUser;
    expect(blocked).toMatchObject({ id: ada.user.id, username: 'ada' });
    const blocks = await http()
      .get('/api/v1/blocks')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect(blocks.body).toEqual([blocked]);

    // The shared list closes for Bob; Ada can neither share nor invite him again.
    const closed = await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .expect(404);
    expect(closed.body).toMatchObject({ errorCode: 'lists.notFound' });
    expect(await contactIds(ada)).toEqual([cyd.user.id]);
    expect(await contactIds(bob)).toEqual([cyd.user.id]);
    const invite = await http()
      .post('/api/v1/agenda/events')
      .set('Cookie', ada.cookie)
      .send({ ...event, participantIds: [bob.user.id] })
      .expect(400);
    expect(invite.body).toMatchObject({
      errorCode: 'agenda.guestsMustBeContacts',
    });

    // Both stay in the group, hidden from each other only.
    const membersSeenBy = async (user: RegisteredUser) =>
      (
        (
          await http()
            .get(`/api/v1/groups/${group.id}`)
            .set('Cookie', user.cookie)
            .expect(200)
        ).body as GroupDetails
      ).members
        .map(({ username }) => username)
        .sort();
    expect(await membersSeenBy(ada)).toEqual(['ada', 'cyd']);
    expect(await membersSeenBy(bob)).toEqual(['bob', 'cyd']);
    expect(await membersSeenBy(cyd)).toEqual(['ada', 'bob', 'cyd']);

    // Ada cannot find Bob or ask him to be friends: he looks like a missing account.
    const search = await http()
      .get('/api/v1/friends/search?q=bo')
      .set('Cookie', ada.cookie)
      .expect(200);
    expect(search.body as UserSearchResult[]).toEqual([]);
    const ask = await http()
      .post('/api/v1/friends/requests')
      .set('Cookie', ada.cookie)
      .send({ userId: bob.user.id })
      .expect(404);
    expect(ask.body).toMatchObject({ errorCode: 'friends.userNotFound' });

    // Unblocking makes them group mates again: the share comes back.
    await http()
      .delete(`/api/v1/blocks/${ada.user.id}`)
      .set('Cookie', bob.cookie)
      .expect(204);
    const reopened = await http()
      .get(`/api/v1/lists/${list.id}`)
      .set('Cookie', bob.cookie)
      .expect(200);
    expect((reopened.body as ListDetail).id).toBe(list.id);
    expect(await membersSeenBy(bob)).toEqual(['ada', 'bob', 'cyd']);
    const after = await http()
      .get('/api/v1/blocks')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect(after.body).toEqual([]);
  });

  it('ends a friendship, which unblocking does not bring back', async () => {
    await http()
      .post('/api/v1/friends/requests')
      .set('Cookie', ada.cookie)
      .send({ userId: bob.user.id })
      .expect(201);
    await http()
      .put(`/api/v1/blocks/${ada.user.id}`)
      .set('Cookie', bob.cookie)
      .expect(200);

    const requests = await http()
      .get('/api/v1/friends/requests')
      .set('Cookie', ada.cookie)
      .expect(200);
    expect(requests.body).toEqual({ incoming: [], outgoing: [] });

    await http()
      .delete(`/api/v1/blocks/${ada.user.id}`)
      .set('Cookie', bob.cookie)
      .expect(204);
    const friends = await http()
      .get('/api/v1/friends')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect(friends.body).toEqual([]);
    const found = await http()
      .get('/api/v1/friends/search?q=ad')
      .set('Cookie', bob.cookie)
      .expect(200);
    expect((found.body as UserSearchResult[])[0]).toMatchObject({
      id: ada.user.id,
      relation: 'none',
    });
  });
});
