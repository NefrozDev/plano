import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withProps, withState } from '@ngrx/signals';
import type { BlockedUser, PublicUser } from '@plano/common';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { FriendsService } from './friends.service';

interface BlocksState {
  /** Whose list `_blocked` is: never shown to another account. */
  _owner: string | null;
  _blocked: readonly BlockedUser[];
}

/**
 * The people the signed-in user blocked. The API keeps the two apart (no
 * friendship, search, invitation or shared group view); this store only lists
 * them, for the Social tab, and runs blocking and unblocking. Its methods
 * reject when the API refuses, for the screen to say so.
 */
export const BlocksStore = signalStore(
  { providedIn: 'root' },
  withState<BlocksState>({ _owner: null, _blocked: [] }),
  withProps(() => ({ _auth: inject(AuthService), _api: inject(FriendsService) })),
  withComputed(({ _owner, _blocked, _auth }) => ({
    blocked: computed(() => (_owner() !== null && _owner() === _auth.user()?.id ? _blocked() : [])),
  })),
  withMethods((store) => {
    const userId = (): string | null => store._auth.user()?.id ?? null;
    /** Applies a change to the list of `id`, if that is the list loaded and still the signed-in user's. */
    const change = (id: string | null, update: (blocked: readonly BlockedUser[]) => readonly BlockedUser[]) => {
      if (id && id === userId() && store._owner() === id) patchState(store, { _blocked: update(store._blocked()) });
    };
    return {
      async load(): Promise<void> {
        const id = userId();
        if (!id) return;
        const blocked = await firstValueFrom(store._api.blocked());
        // Signed out or switched account meanwhile: not theirs.
        if (userId() === id) patchState(store, { _owner: id, _blocked: blocked });
      },
      async block(user: PublicUser): Promise<BlockedUser> {
        const id = userId();
        const blocked = await firstValueFrom(store._api.block(user.id));
        change(id, (list) => [blocked, ...list.filter((other) => other.id !== blocked.id)]);
        return blocked;
      },
      async unblock(user: PublicUser): Promise<void> {
        const id = userId();
        await firstValueFrom(store._api.unblock(user.id));
        change(id, (list) => list.filter((other) => other.id !== user.id));
      },
    };
  }),
);
