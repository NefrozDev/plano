import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ListEntryChat, ListEntryComment } from '@plano/common';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { httpErrorMessage } from '../../../core/http/http-error-message';
import { t } from '../../../core/i18n/translate';
import { toPerson } from '../../../core/people/people';
import { formatDate, toIsoDate, toTimeOfDay } from '../../../core/time/dates';
import { AutoGrowDirective } from '../../../shared/ui/auto-grow.directive';
import { NewsDotComponent } from '../../../shared/ui/news-dot.component';
import { UserAvatarComponent } from '../../../shared/ui/user-avatar.component';
import { ListsApiService } from '../lists-api.service';

/** What the template shows for a message. */
interface MessageView {
  comment: ListEntryComment;
  mine: boolean;
  author: ReturnType<typeof toPerson> | null;
  when: string;
  removable: boolean;
  unread: boolean;
}

/**
 * The chat under an entry: everyone who can open the list reads and writes in
 * it, viewers included. Following it notifies the user of new messages; adding
 * the entry, being assigned it or writing in it follows it on the server.
 * Reloaded whenever the entry's message count changes, as a live list update
 * brings someone else's message. Newest first under the field, so the latest
 * answers are read without scrolling; messages of others written since the
 * user last opened it stay marked until another entry is opened.
 */
@Component({
  selector: 'app-list-entry-chat',
  imports: [AutoGrowDirective, NewsDotComponent, TranslocoPipe, UserAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="entry-chat" aria-labelledby="entry-chat-title">
      <header>
        <h3 id="entry-chat-title">{{ 'lists.entry.chat.heading' | transloco }}</h3>
        <button
          class="follow"
          type="button"
          [class.on]="following()"
          [attr.aria-pressed]="following()"
          [disabled]="!loaded()"
          (click)="toggleFollowing()"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" /></svg>
          {{ 'lists.entry.chat.follow' | transloco }}
        </button>
      </header>
      <p class="hint" aria-live="polite">
        @if (loaded()) {
          {{ (following() ? 'lists.entry.chat.followingHint' : 'lists.entry.chat.notFollowingHint') | transloco }}
        }
      </p>

      <form class="composer" (submit)="$event.preventDefault(); send(field)">
        <textarea
          #field
          appAutoGrow
          rows="1"
          maxlength="1000"
          [attr.aria-label]="'lists.entry.chat.yourMessage' | transloco"
          [placeholder]="'lists.entry.chat.writeMessage' | transloco"
          (keydown)="onKeydown($event, field)"
        ></textarea>
        <button class="send" type="submit" [disabled]="sending()" [attr.aria-label]="'lists.entry.chat.send' | transloco">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-4 16-4-7zM12 13l8-9" /></svg>
        </button>
      </form>

      @if (error(); as message) {
        <p class="field-error" role="alert">{{ message }}</p>
      }

      <ol class="messages">
        @for (message of messages(); track message.comment.id) {
          <li [class.mine]="message.mine" [class.unread]="message.unread">
            @if (!message.mine) {
              @if (message.author; as author) {
                <app-user-avatar [user]="author" [size]="28" />
              } @else {
                <span class="no-avatar" aria-hidden="true"></span>
              }
            }
            <div class="bubble">
              <p class="meta">
                <b>{{ message.mine ? ('lists.entry.chat.you' | transloco) : (message.author?.name ?? ('lists.entry.deletedAccount' | transloco)) }}</b>
                <small>{{ message.when }}</small>
                @if (message.unread) {
                  <app-news-dot />
                }
              </p>
              <p class="body">{{ message.comment.body }}</p>
            </div>
            @if (message.removable) {
              <button
                class="remove"
                type="button"
                [attr.aria-label]="'lists.entry.chat.deleteMessage' | transloco"
                (click)="remove(message.comment.id)"
              >×</button>
            }
          </li>
        } @empty {
          @if (loaded()) {
            <li class="empty">{{ 'lists.entry.chat.empty' | transloco }}</li>
          }
        }
      </ol>
    </section>
  `,
  styles: `
    :host { display: block; margin-top: .75rem; background: white; }
    .entry-chat { padding: 1rem 1.25rem 1.25rem; }
    header { display: flex; gap: .75rem; align-items: center; justify-content: space-between; }
    h3 { margin: 0; color: #283247; font-size: .8rem; font-weight: 750; }
    .follow { display: inline-flex; min-height: 2rem; gap: .35rem; align-items: center; padding: .25rem .7rem; border: 1px solid #c3cad6; border-radius: 999px; background: white; color: #344054; cursor: pointer; font: inherit; font-size: .72rem; font-weight: 650; }
    .follow.on { border-color: var(--color-primary); background: color-mix(in srgb, var(--color-primary) 10%, white); color: var(--color-primary); }
    .follow:disabled { cursor: default; }
    .follow svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 2; }
    .follow.on svg { fill: currentColor; }
    .hint { min-height: 1em; margin: .35rem 0 .8rem; color: var(--color-text-muted); font-size: .7rem; }
    .messages { display: grid; gap: .6rem; margin: 0; padding: 0; list-style: none; }
    .messages li { display: flex; gap: .45rem; align-items: flex-end; }
    .messages li.mine { flex-direction: row-reverse; }
    .no-avatar { width: 28px; height: 28px; flex: none; border-radius: 50%; background: #dfe3ea; }
    .bubble { max-width: min(80%, 32rem); padding: .45rem .7rem; border-radius: .9rem .9rem .9rem .25rem; background: #f0f3f8; }
    .mine .bubble { border-radius: .9rem .9rem .25rem .9rem; background: color-mix(in srgb, var(--color-primary) 12%, white); }
    /* A warm tint, the news dot's colour, beside the dot itself: colour alone would not tell. */
    .unread .bubble { background: #fdf3d7; box-shadow: inset 0 0 0 1px #ecd391; }
    .meta { display: flex; flex-wrap: wrap; gap: .1rem .45rem; align-items: baseline; margin: 0; font-size: .7rem; }
    .meta app-news-dot { align-self: center; }
    .meta small { color: var(--color-text-muted); font-size: .64rem; }
    .body { margin: .15rem 0 0; color: var(--color-text); font-size: .8rem; line-height: 1.4; overflow-wrap: anywhere; white-space: pre-wrap; }
    .remove { width: 1.6rem; height: 1.6rem; flex: none; border: 0; border-radius: .4rem; background: transparent; color: var(--color-text-muted); cursor: pointer; font-size: .95rem; }
    .remove:hover { background: #f2f4f8; color: #4b5468; }
    .empty { color: var(--color-text-muted); font-size: .74rem; }
    .composer { display: grid; grid-template-columns: 1fr auto; gap: .5rem; align-items: end; margin-bottom: .9rem; }
    .composer textarea { display: block; width: 100%; min-height: 2.5rem; max-height: 10rem; box-sizing: border-box; padding: .55rem .8rem; border: 1px solid #c3cad6; border-radius: 1.25rem; background: white; color: var(--color-text); font: inherit; font-size: .8rem; line-height: 1.35; resize: none; }
    .composer textarea:focus { border-color: var(--color-primary); outline: 2px solid color-mix(in srgb, var(--color-primary) 35%, transparent); outline-offset: 1px; }
    .send { display: grid; width: 2.5rem; height: 2.5rem; place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--color-primary); color: white; cursor: pointer; }
    .send:disabled { opacity: .6; cursor: default; }
    .send svg { width: 1.15rem; height: 1.15rem; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 2; }
  `,
})
export class ListEntryChatComponent {
  private readonly api = inject(ListsApiService);
  private readonly auth = inject(AuthService);
  private readonly userId = computed(() => this.auth.user()?.id ?? null);

  readonly listId = input.required<string>();
  readonly entryId = input.required<string>();
  /** Changes when someone writes or removes a message: the chat reloads. */
  readonly commentCount = input(0);
  /** The list's owner can remove any message, others only their own. */
  readonly isOwner = input(false);

  readonly comments = signal<readonly ListEntryComment[]>([]);
  readonly following = signal(false);
  readonly loaded = signal(false);
  readonly sending = signal(false);
  readonly error = signal('');
  /** Messages new to the user, kept while this entry stays open although reloading reads them. */
  readonly unread = signal<ReadonlySet<string>>(new Set());
  private unreadEntry = '';

  /** Newest first. */
  readonly messages = computed<readonly MessageView[]>(() => {
    const me = this.userId();
    const unread = this.unread();
    return this.comments()
      .map((comment) => {
        const mine = !!me && comment.author?.id === me;
        return {
          comment,
          mine,
          author: comment.author ? toPerson(comment.author) : null,
          when: this.when(comment.createdAt),
          removable: mine || this.isOwner(),
          unread: !mine && unread.has(comment.id),
        };
      })
      .reverse();
  });

  constructor() {
    effect(() => {
      const listId = this.listId();
      const entryId = this.entryId();
      this.commentCount();
      untracked(() => void this.load(listId, entryId));
    });
  }

  /** Enter sends; Shift+Enter, or Ctrl/Cmd+Enter, starts a new line. */
  onKeydown(event: KeyboardEvent, field: HTMLTextAreaElement): void {
    // Enter also confirms an input method's composition (Japanese, Chinese…).
    if (event.key !== 'Enter' || event.isComposing || event.shiftKey) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input'));
      return;
    }
    void this.send(field);
  }

  async send(field: HTMLTextAreaElement): Promise<void> {
    const body = field.value.trim();
    if (!body || this.sending()) return;
    this.sending.set(true);
    await this.attempt(async () => {
      const comment = await firstValueFrom(this.api.addComment(this.listId(), this.entryId(), { body }));
      this.comments.update((comments) => (comments.some(({ id }) => id === comment.id) ? comments : [...comments, comment]));
      // Writing follows the chat on the server.
      this.following.set(true);
      field.value = '';
      field.dispatchEvent(new Event('input'));
    });
    this.sending.set(false);
  }

  async remove(commentId: string): Promise<void> {
    await this.attempt(async () => {
      await firstValueFrom(this.api.removeComment(this.listId(), this.entryId(), commentId));
      this.comments.update((comments) => comments.filter(({ id }) => id !== commentId));
    });
  }

  /** Shown at once, put back if the server refuses. */
  async toggleFollowing(): Promise<void> {
    const following = !this.following();
    this.following.set(following);
    await this.attempt(
      () => firstValueFrom(this.api.setFollowing(this.listId(), this.entryId(), { following })),
      () => this.following.set(!following),
    );
  }

  private when(timestamp: string): string {
    const date = new Date(timestamp);
    return t('agenda.dayAtTime', { day: formatDate(toIsoDate(date)), time: toTimeOfDay(date) });
  }

  private async load(listId: string, entryId: string): Promise<void> {
    await this.attempt(async () => {
      const chat = await firstValueFrom(this.api.findChat(listId, entryId));
      // Another entry may have been opened in the meantime.
      if (this.listId() !== listId || this.entryId() !== entryId) return;
      this.comments.set(chat.comments);
      this.markUnread(chat, `${listId}/${entryId}`);
      this.following.set(chat.following);
      this.loaded.set(true);
    });
  }

  private markUnread({ comments, readAt }: ListEntryChat, entry: string): void {
    const me = this.userId();
    const since = readAt ? Date.parse(readAt) : Number.NEGATIVE_INFINITY;
    const fresh = comments
      .filter(({ author, createdAt }) => author?.id !== me && Date.parse(createdAt) > since)
      .map(({ id }) => id);
    if (entry !== this.unreadEntry) {
      this.unreadEntry = entry;
      this.unread.set(new Set(fresh));
    } else if (fresh.length) {
      this.unread.update((ids) => new Set([...ids, ...fresh]));
    }
  }

  private async attempt(action: () => Promise<unknown>, undo?: () => void): Promise<void> {
    this.error.set('');
    try {
      await action();
    } catch (error) {
      undo?.();
      this.error.set(httpErrorMessage(error, { fallback: t('lists.entry.chat.failed'), useServerCode: true }));
    }
  }
}
