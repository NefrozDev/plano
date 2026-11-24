import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import type { ListEntryChat, ListEntryComment } from '@plano/common';
import { AuthService } from '../../../core/auth/auth.service';
import { providePlanoTesting, settle } from '../../../testing/plano-testing';
import { MEMBER_ID, OWNER_ID } from '../testing/lists-fixtures';
import { ListEntryChatComponent } from './list-entry-chat.component';

const CHAT_URL = '/api/v1/lists/list-1/entries/milk/comments';

function comment(id: string, authorId: string | null, body: string): ListEntryComment {
  return {
    id,
    body,
    author: authorId
      ? { id: authorId, name: authorId === OWNER_ID ? 'Ada Lovelace' : 'Bob Martin', avatarVersion: null }
      : null,
    createdAt: '2026-10-14T17:05:00.000Z',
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

  const conversation: ListEntryChat = {
    following: true,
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

  it('shows the messages oldest first, the signed-in user as "Vous" on their own side', async () => {
    await render(conversation);

    expect(messages().map((item) => item.querySelector('.body')?.textContent)).toEqual(['Entier ou demi ?', 'Demi-écrémé.']);
    expect(messages()[0].querySelector('.meta b')?.textContent).toBe('Ada Lovelace');
    expect(messages()[0].classList).not.toContain('mine');
    expect(messages()[0].querySelector('app-user-avatar')).not.toBeNull();
    expect(messages()[1].querySelector('.meta b')?.textContent).toBe('Vous');
    expect(messages()[1].classList).toContain('mine');
    expect(messages()[1].querySelector('app-user-avatar')).toBeNull();
  });

  it('says whether the user is notified of new messages', async () => {
    await render(conversation);

    expect(followButton().getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('.hint')?.textContent).toContain('Vous êtes notifié(e) de chaque nouveau message.');
  });

  it('invites to start the talk when there is no message yet', async () => {
    await render({ comments: [], following: false });

    expect(element.textContent).toContain('Aucun message pour l’instant.');
    expect(followButton().getAttribute('aria-pressed')).toBe('false');
  });

  it('names a deleted account', async () => {
    await render({ comments: [comment('c1', null, 'Bonjour')], following: false });

    expect(messages()[0].querySelector('.meta b')?.textContent).toBe('Compte supprimé');
  });

  it('sends a trimmed message, shows it and empties the field', async () => {
    await render({ comments: [], following: false });
    field().value = '  Bio si possible  ';

    await submit();
    const request = http.expectOne(CHAT_URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ body: 'Bio si possible' });
    request.flush(comment('c3', MEMBER_ID, 'Bio si possible'));
    await settle();
    fixture.detectChanges();

    expect(messages().map((item) => item.querySelector('.body')?.textContent)).toEqual(['Bio si possible']);
    expect(field().value).toBe('');
    // Writing follows the chat, as the server records.
    expect(followButton().getAttribute('aria-pressed')).toBe('true');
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

    expect(messages()[0].querySelector('.remove')).toBeNull();
    (messages()[1].querySelector('.remove') as HTMLButtonElement).click();
    await settle();
    fixture.detectChanges();
    const request = http.expectOne(`${CHAT_URL}/c2`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await settle();
    fixture.detectChanges();

    expect(messages().map((item) => item.querySelector('.body')?.textContent)).toEqual(['Entier ou demi ?']);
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
