import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import type { ListEntryChat, ListEntryComment } from '@plano/common';
import { AuthService } from '../../../core/auth/auth.service';
import { providePlanoTesting, settle } from '../../../testing/plano-testing';
import { MEMBER_ID, OWNER_ID } from '../testing/lists-fixtures';
import { ListEntryChatComponent } from './list-entry-chat.component';

const CHAT_URL = '/api/v1/lists/list-1/entries/milk/comments';

function comment(id: string, authorId: string | null, body: string, createdAt = '2026-10-14T17:05:00.000Z'): ListEntryComment {
  return {
    id,
    body,
    author: authorId
      ? { id: authorId, name: authorId === OWNER_ID ? 'Ada Lovelace' : 'Bob Martin', avatarVersion: null }
      : null,
    createdAt,
  };
}

describe('ListEntryChatComponent', () => {
  let fixture: ComponentFixture<ListEntryChatComponent>;
  let element: HTMLElement;
  let http: HttpTestingController;

  /** Signed in as Bob, an editor of Ada's list, unless `isOwner`. */
  async function render(chat: ListEntryChat, { isOwner = false } = {}): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        providePlanoTesting(),
        { provide: AuthService, useValue: { user: signal({ id: isOwner ? OWNER_ID : MEMBER_ID }) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ListEntryChatComponent);
    fixture.componentRef.setInput('listId', 'list-1');
    fixture.componentRef.setInput('entryId', 'milk');
    fixture.componentRef.setInput('commentCount', chat.comments.length);
    fixture.componentRef.setInput('isOwner', isOwner);
    fixture.detectChanges();
    element = fixture.nativeElement as HTMLElement;
    const request = http.expectOne(CHAT_URL);
    expect(request.request.method).toBe('GET');
    request.flush(chat);
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  /** Bob already read both messages. */
  const conversation: ListEntryChat = {
    following: true,
    readAt: '2026-10-14T18:00:00.000Z',
    comments: [comment('c1', OWNER_ID, 'Entier ou demi ?'), comment('c2', MEMBER_ID, 'Demi-écrémé.')],
  };
  const messages = () => Array.from(element.querySelectorAll('.messages li'));
  const followButton = () => element.querySelector('.follow') as HTMLButtonElement;
  const field = () => element.querySelector('.composer textarea') as HTMLTextAreaElement;
  const submit = async () => {
    (element.querySelector('.composer') as HTMLFormElement).requestSubmit();
    await settle();
    fixture.detectChanges();
  };

  const bodies = () => messages().map((item) => item.querySelector('.body')?.textContent);
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    field().dispatchEvent(event);
    return event;
  };

  it('shows the messages newest first, the signed-in user as "Vous" on their own side', async () => {
    await render(conversation);

    expect(bodies()).toEqual(['Demi-écrémé.', 'Entier ou demi ?']);
    expect(messages()[1].querySelector('.meta b')?.textContent).toBe('Ada Lovelace');
    expect(messages()[1].classList).not.toContain('mine');
    expect(messages()[1].querySelector('app-user-avatar')).not.toBeNull();
    expect(messages()[0].querySelector('.meta b')?.textContent).toBe('Vous');
    expect(messages()[0].classList).toContain('mine');
    expect(messages()[0].querySelector('app-user-avatar')).toBeNull();
  });

  it('puts the field above the messages, so the latest are read right under it', async () => {
    await render(conversation);

    const composer = element.querySelector('.composer') as HTMLElement;
    const list = element.querySelector('.messages') as HTMLElement;
    expect(composer.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says whether the user is notified of new messages', async () => {
    await render(conversation);

    expect(followButton().getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('.hint')?.textContent).toContain('Vous êtes notifié(e) de chaque nouveau message.');
  });

  it('invites to start the talk when there is no message yet', async () => {
    await render({ comments: [], following: false, readAt: null });

    expect(element.textContent).toContain('Aucun message pour l’instant.');
    expect(followButton().getAttribute('aria-pressed')).toBe('false');
  });

  it('names a deleted account', async () => {
    await render({ comments: [comment('c1', null, 'Bonjour')], following: false, readAt: null });

    expect(messages()[0].querySelector('.meta b')?.textContent).toBe('Compte supprimé');
  });

  it('sends a trimmed message, shows it and empties the field', async () => {
    await render({ comments: [], following: false, readAt: null });
    field().value = '  Bio si possible  ';

    await submit();
    const request = http.expectOne(CHAT_URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ body: 'Bio si possible' });
    request.flush(comment('c3', MEMBER_ID, 'Bio si possible'));
    await settle();
    fixture.detectChanges();

    expect(bodies()).toEqual(['Bio si possible']);
    expect(messages()[0].classList).not.toContain('unread');
    expect(field().value).toBe('');
    // Writing follows the chat, as the server records.
    expect(followButton().getAttribute('aria-pressed')).toBe('true');
  });

  it('puts a sent message on top', async () => {
    await render(conversation);
    field().value = 'Bio si possible';

    await submit();
    http.expectOne(CHAT_URL).flush(comment('c3', MEMBER_ID, 'Bio si possible', '2026-10-14T19:00:00.000Z'));
    await settle();
    fixture.detectChanges();

    expect(bodies()).toEqual(['Bio si possible', 'Demi-écrémé.', 'Entier ou demi ?']);
  });

  it('sends the message on Enter, without writing a new line', async () => {
    await render(conversation);
    field().value = 'Bio si possible';

    const event = press({});
    await settle();

    expect(event.defaultPrevented).toBe(true);
    const request = http.expectOne(CHAT_URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ body: 'Bio si possible' });
    request.flush(comment('c3', MEMBER_ID, 'Bio si possible'));
    await settle();
    expect(field().value).toBe('');
  });

  it('writes a new line on Ctrl+Enter, where the caret is, and sends nothing', async () => {
    await render(conversation);
    field().value = 'Bio si possible';
    field().setSelectionRange(3, 3);

    const event = press({ ctrlKey: true });
    await settle();

    expect(event.defaultPrevented).toBe(true);
    expect(field().value).toBe('Bio\n si possible');
    expect(field().selectionStart).toBe(4);
    http.expectNone(CHAT_URL);
  });

  it('lets Shift+Enter write a new line itself and sends nothing', async () => {
    await render(conversation);
    field().value = 'Bio';

    const event = press({ shiftKey: true });
    await settle();

    // Left to the browser, which writes the line break.
    expect(event.defaultPrevented).toBe(false);
    http.expectNone(CHAT_URL);
  });

  it('sends nothing while an input method composes a word', async () => {
    await render(conversation);
    field().value = 'にほん';

    const event = press({ isComposing: true });
    await settle();

    expect(event.defaultPrevented).toBe(false);
    http.expectNone(CHAT_URL);
  });

  it('marks the messages of others written since the user last opened the chat', async () => {
    await render({
      following: true,
      readAt: '2026-10-14T17:10:00.000Z',
      comments: [
        comment('c1', OWNER_ID, 'Entier ou demi ?', '2026-10-14T17:00:00.000Z'),
        comment('c2', OWNER_ID, 'Ou du lait d’avoine ?', '2026-10-14T17:20:00.000Z'),
        comment('c3', MEMBER_ID, 'Demi-écrémé.', '2026-10-14T17:30:00.000Z'),
      ],
    });

    expect(messages().map((item) => item.classList.contains('unread'))).toEqual([false, true, false]);
    expect(messages()[1].querySelector('app-news-dot')).not.toBeNull();
    expect(element.querySelectorAll('app-news-dot')).toHaveLength(1);
  });

  it('marks every message of others on a first visit', async () => {
    await render({ ...conversation, readAt: null });

    expect(messages().map((item) => item.classList.contains('unread'))).toEqual([false, true]);
  });

  it('keeps the marks when a live update reloads the chat, and marks what it brings', async () => {
    await render({ ...conversation, readAt: '2026-10-14T17:00:00.000Z' });
    expect(messages().map((item) => item.classList.contains('unread'))).toEqual([false, true]);

    fixture.componentRef.setInput('commentCount', 3);
    fixture.detectChanges();
    // Opening it moved the server's marker: on reload nothing earlier is new any more.
    http.expectOne(CHAT_URL).flush({
      ...conversation,
      readAt: '2026-10-14T18:00:00.000Z',
      comments: [...conversation.comments, comment('c3', OWNER_ID, 'Merci', '2026-10-14T18:05:00.000Z')],
    });
    await settle();
    fixture.detectChanges();

    expect(bodies()).toEqual(['Merci', 'Demi-écrémé.', 'Entier ou demi ?']);
    expect(messages().map((item) => item.classList.contains('unread'))).toEqual([true, false, true]);
  });

  it('forgets the marks of the previous entry when another one is opened', async () => {
    await render({ ...conversation, readAt: null });

    fixture.componentRef.setInput('entryId', 'eggs');
    fixture.detectChanges();
    http
      .expectOne('/api/v1/lists/list-1/entries/eggs/comments')
      .flush({ following: false, readAt: '2026-10-14T18:00:00.000Z', comments: [comment('c1', OWNER_ID, 'Bio ?')] });
    await settle();
    fixture.detectChanges();

    expect(bodies()).toEqual(['Bio ?']);
    expect(messages()[0].classList).not.toContain('unread');
  });

  it('sends nothing for a blank message', async () => {
    await render(conversation);
    field().value = '   \n ';

    await submit();

    http.expectNone(CHAT_URL);
    expect(messages()).toHaveLength(2);
  });

  it('keeps the text and shows why when the message is refused', async () => {
    await render(conversation);
    field().value = 'Encore là ?';

    await submit();
    http
      .expectOne(CHAT_URL)
      .flush({ errorCode: 'lists.notFound', message: 'List not found.' }, { status: 404, statusText: 'Not Found' });
    await settle();
    fixture.detectChanges();

    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Cette liste n’existe plus');
    expect(field().value).toBe('Encore là ?');
    expect(messages()).toHaveLength(2);
  });

  it('unfollows at once and saves it', async () => {
    await render(conversation);

    followButton().click();
    await settle();
    fixture.detectChanges();
    const request = http.expectOne('/api/v1/lists/list-1/entries/milk/following');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ following: false });
    expect(followButton().getAttribute('aria-pressed')).toBe('false');
    request.flush(null);
    await settle();
    fixture.detectChanges();

    expect(element.querySelector('.hint')?.textContent).toContain('Vous n’êtes pas notifié(e)');
    expect(element.querySelector('[role="alert"]')).toBeNull();
  });

  it('puts the choice back when it cannot be saved', async () => {
    await render(conversation);

    followButton().click();
    await settle();
    fixture.detectChanges();
    http.expectOne('/api/v1/lists/list-1/entries/milk/following').flush(null, { status: 500, statusText: 'Error' });
    await settle();
    fixture.detectChanges();

    expect(followButton().getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Le message n’a pas pu être envoyé');
  });

  it('lets a member remove only their own messages', async () => {
    await render(conversation);

    expect(messages()[1].querySelector('.remove')).toBeNull();
    (messages()[0].querySelector('.remove') as HTMLButtonElement).click();
    await settle();
    fixture.detectChanges();
    const request = http.expectOne(`${CHAT_URL}/c2`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await settle();
    fixture.detectChanges();

    expect(bodies()).toEqual(['Entier ou demi ?']);
  });

  it('lets the owner remove anyone’s message', async () => {
    await render(conversation, { isOwner: true });

    expect(messages().every((item) => item.querySelector('.remove'))).toBe(true);
  });

  it('reloads when the message count changes, as a live update brings someone else’s', async () => {
    await render(conversation);

    fixture.componentRef.setInput('commentCount', 3);
    fixture.detectChanges();
    http.expectOne(CHAT_URL).flush({ ...conversation, comments: [...conversation.comments, comment('c3', OWNER_ID, 'Merci')] });
    await settle();
    fixture.detectChanges();

    expect(messages()).toHaveLength(3);
  });
});
