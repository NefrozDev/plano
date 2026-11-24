import { signal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { BlockedUser, PublicUser } from '@plano/common';
import { providePlanoTesting, settle } from '../../testing/plano-testing';
import { AuthService } from '../auth/auth.service';
import { BlocksStore } from './blocks.store';

const person = (id: string, firstName: string): PublicUser => ({
  id,
  firstName,
  lastName: 'Test',
  username: firstName.toLowerCase(),
  avatarVersion: null,
});
const blockedOf = (user: PublicUser, blockedAt = '2026-10-12T08:00:00.000Z'): BlockedUser => ({ ...user, blockedAt });
const bob = person('user-bob', 'Bob');
const cyd = person('user-cyd', 'Cyd');

describe('BlocksStore', () => {
  let http: HttpTestingController;
  let store: InstanceType<typeof BlocksStore>;
  const user = signal<{ id: string } | null>({ id: 'ada' });

  /** Loads the store with these people as blocked. */
  async function load(blocked: BlockedUser[]): Promise<void> {
    const done = store.load();
    http.expectOne({ method: 'GET', url: '/api/v1/blocks' }).flush(blocked);
    await done;
  }

  beforeEach(() => {
    user.set({ id: 'ada' });
    TestBed.configureTestingModule({
      providers: [...providePlanoTesting(), { provide: AuthService, useValue: { user } }],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(BlocksStore);
  });

  afterEach(() => http.verify());

  it('lists nobody and asks nothing until loaded', () => {
    expect(store.blocked()).toEqual([]);
    http.expectNone('/api/v1/blocks');
    expect(http.match(() => true)).toEqual([]);
  });

  it('loads the signed-in user list', async () => {
    await load([blockedOf(bob)]);

    expect(store.blocked()).toEqual([blockedOf(bob)]);
  });

  it('asks nothing when signed out', async () => {
    user.set(null);

    await store.load();

    http.expectNone('/api/v1/blocks');
    expect(store.blocked()).toEqual([]);
  });

  it('never shows a list to another account, nor keeps one that arrives after a switch', async () => {
    await load([blockedOf(bob)]);
    user.set({ id: 'zoe' });
    expect(store.blocked()).toEqual([]);

    const done = store.load();
    user.set({ id: 'ada' });
    http.expectOne('/api/v1/blocks').flush([blockedOf(cyd)]);
    await done;

    expect(store.blocked()).toEqual([blockedOf(bob)]);
  });

  it('puts a newly blocked person first, once, and returns them', async () => {
    await load([blockedOf(bob)]);

    const blocking = store.block(cyd);
    const request = http.expectOne('/api/v1/blocks/user-cyd');
    expect(request.request.method).toBe('PUT');
    request.flush(blockedOf(cyd, '2026-10-15T08:00:00.000Z'));
    await expect(blocking).resolves.toEqual(blockedOf(cyd, '2026-10-15T08:00:00.000Z'));
    expect(store.blocked().map(({ id }) => id)).toEqual(['user-cyd', 'user-bob']);

    const again = store.block(bob);
    http.expectOne('/api/v1/blocks/user-bob').flush(blockedOf(bob));
    await again;
    expect(store.blocked().map(({ id }) => id)).toEqual(['user-bob', 'user-cyd']);
  });

  it('removes an unblocked person', async () => {
    await load([blockedOf(bob), blockedOf(cyd)]);

    const unblocking = store.unblock(bob);
    const request = http.expectOne('/api/v1/blocks/user-bob');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await unblocking;

    expect(store.blocked()).toEqual([blockedOf(cyd)]);
  });

  it('rejects and keeps the list when the API refuses', async () => {
    await load([blockedOf(bob)]);

    const blocking = store.block(cyd);
    http.expectOne('/api/v1/blocks/user-cyd').flush({ errorCode: 'friends.userNotFound' }, { status: 404, statusText: 'Not Found' });
    await expect(blocking).rejects.toBeTruthy();
    const unblocking = store.unblock(bob);
    http.expectOne('/api/v1/blocks/user-bob').flush({}, { status: 500, statusText: 'Server Error' });
    await expect(unblocking).rejects.toBeTruthy();

    expect(store.blocked()).toEqual([blockedOf(bob)]);
  });

  it('leaves an unloaded list alone, so a partial one never shows', async () => {
    const blocking = store.block(cyd);
    http.expectOne('/api/v1/blocks/user-cyd').flush(blockedOf(cyd));
    await blocking;
    await settle();

    expect(store.blocked()).toEqual([]);
  });
});
