import { onTestFinished } from 'vitest';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { userEvent } from 'vitest/browser';
import type { UpdateEntryRequest } from '@plano/common';
import { MEMBER_ID, entry, listDetail } from '../testing/lists-fixtures';
import { HttpTestingController } from '@angular/common/http/testing';
import { providePlanoTesting } from '../../../testing/plano-testing';
import { ListEntryDetailsComponent } from './list-entry-details.component';

describe('ListEntryDetailsComponent', () => {
  let fixture: ComponentFixture<ListEntryDetailsComponent>;
  let element: HTMLElement;
  let changes: UpdateEntryRequest[];
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: providePlanoTesting() });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ListEntryDetailsComponent);
    fixture.componentRef.setInput('entry', entry('milk', 'Lait', { assignedTo: MEMBER_ID }));
    fixture.componentRef.setInput('listId', 'list-1');
    fixture.componentRef.setInput('listTitle', 'Courses');
    fixture.componentRef.setInput('sectionName', 'Produits frais');
    fixture.componentRef.setInput('members', listDetail().members);
    changes = [];
    fixture.componentInstance.entryChange.subscribe((change) => changes.push(change));
    fixture.detectChanges();
    element = fixture.nativeElement as HTMLElement;
  });

  const field = <T extends HTMLElement>(selector: string) => element.querySelector(selector) as T;

  it('shows who added the entry and when, and its assignee', () => {
    expect(element.textContent).toContain('Ada Lovelace');
    expect(element.textContent).toContain('13 octobre 2026');
    expect(field<HTMLSelectElement>('select').value).toBe(MEMBER_ID);
  });

  it('emits each change when a field is committed, mapping empty values to null', () => {
    const name = field<HTMLTextAreaElement>('.entry-name-editor textarea');
    name.value = '  Lait entier ';
    name.dispatchEvent(new Event('change'));
    const assignee = field<HTMLSelectElement>('select');
    assignee.value = '';
    assignee.dispatchEvent(new Event('change'));
    const reminder = field<HTMLInputElement>('input[type="datetime-local"]');
    reminder.value = '';
    reminder.dispatchEvent(new Event('change'));

    expect(changes).toEqual([{ name: 'Lait entier' }, { assignedTo: null }, { reminder: null }]);
  });

  it('saves the name when Enter is pressed in it, once', async () => {
    // In the document, so the field can hold the focus that Enter takes away.
    document.body.append(element);
    onTestFinished(() => element.remove());
    const name = field<HTMLTextAreaElement>('.entry-name-editor textarea');
    await userEvent.fill(name, 'Lait entier');
    await userEvent.keyboard('{Enter}');

    expect(document.activeElement).not.toBe(name);
    expect(changes).toEqual([{ name: 'Lait entier' }]);
  });

  it('wraps a long name onto new lines instead of scrolling it sideways', () => {
    const name = field<HTMLTextAreaElement>('.entry-name-editor textarea');
    const oneLine = name.getBoundingClientRect().height;
    name.value = 'Lait entier bio demi-écrémé de la ferme du coin, en bouteille de verre consignée';
    name.dispatchEvent(new Event('input'));

    expect(name.getBoundingClientRect().height).toBeGreaterThan(oneLine);
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    expect(changes).toEqual([]);
  });

  it('saves a pasted name with line breaks as one line', () => {
    const name = field<HTMLTextAreaElement>('.entry-name-editor textarea');
    name.value = 'Lait\n  entier\n';
    name.dispatchEvent(new Event('change'));

    expect(changes).toEqual([{ name: 'Lait entier' }]);
  });

  it('joins Windows line breaks and skips blank pasted lines', () => {
    const name = field<HTMLTextAreaElement>('.entry-name-editor textarea');
    name.value = ' Lait \r\n\r\n\t entier\r\n';
    name.dispatchEvent(new Event('change'));

    expect(changes).toEqual([{ name: 'Lait entier' }]);
  });

  it('restores the name instead of saving a blank one', () => {
    const name = field<HTMLTextAreaElement>('.entry-name-editor textarea');
    name.value = '   ';
    name.dispatchEvent(new Event('change'));

    expect(changes).toEqual([]);
    expect(name.value).toBe('Lait');
  });

  it('disables every field for viewers, but lets them talk in the chat', () => {
    fixture.componentRef.setInput('readonly', true);
    fixture.detectChanges();

    const controls = Array.from(
      element.querySelectorAll<HTMLInputElement>(
        '.entry-name-editor textarea, .details-toggle, .detail-fields :is(input, select, textarea)',
      ),
    );
    expect(controls.length).toBe(5);
    expect(controls.every((control) => control.disabled)).toBe(true);
    expect(field<HTMLTextAreaElement>('app-list-entry-chat textarea').disabled).toBe(false);
  });

  it('keeps the notes short, growing with their text', () => {
    const notes = field<HTMLTextAreaElement>('.detail-notes textarea');
    expect(notes.rows).toBe(1);
    const empty = notes.getBoundingClientRect().height;
    notes.value = ['Une ligne', 'une autre', 'et une troisième'].join('\n');
    notes.dispatchEvent(new Event('input'));

    expect(notes.getBoundingClientRect().height).toBeGreaterThan(empty);
  });

  it('opens the chat of this entry, under the fields', () => {
    const request = http.expectOne('/api/v1/lists/list-1/entries/milk/comments');
    expect(request.request.method).toBe('GET');
    request.flush({ comments: [], following: true });

    const chat = field('app-list-entry-chat');
    expect(field('.detail-fields').compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

@Component({
  imports: [ListEntryDetailsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-list-entry-details
    [entry]="entry"
    listId="list-1"
    listTitle="Courses"
    sectionName="Produits frais"
    [members]="members"
    (entryChange)="received.push($event)"
  />`,
})
class EntryDetailsHostComponent {
  readonly entry = entry('milk', 'Lait', { assignedTo: MEMBER_ID });
  readonly members = listDetail().members;
  readonly received: unknown[] = [];
}

describe('ListEntryDetailsComponent in a parent template', () => {
  it('hands the parent only update requests, never the bubbling DOM change events', () => {
    TestBed.configureTestingModule({ providers: providePlanoTesting() });
    const fixture = TestBed.createComponent(EntryDetailsHostComponent);
    fixture.detectChanges();
    const assignee = (fixture.nativeElement as HTMLElement).querySelector('select') as HTMLSelectElement;
    assignee.value = '';
    assignee.dispatchEvent(new Event('change', { bubbles: true }));

    expect(fixture.componentInstance.received).toEqual([{ assignedTo: null }]);
  });
});
