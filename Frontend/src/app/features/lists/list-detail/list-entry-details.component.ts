import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ListEntry, ListMember, UpdateEntryRequest } from '@plano/common';
import { formatLocale } from '../../../core/i18n/translate';
import { AutoGrowDirective } from '../../../shared/ui/auto-grow.directive';
import { CommitOnEnterDirective } from '../../../shared/ui/commit-on-enter.directive';
import { ListEntryChatComponent } from './list-entry-chat.component';

/**
 * Full-screen editor of one entry. Text fields are saved when they lose focus
 * (`change`), not on every keystroke; viewers see the fields disabled but can
 * still talk in the entry's chat.
 */
@Component({
  selector: 'app-list-entry-details',
  imports: [TranslocoPipe, AutoGrowDirective, CommitOnEnterDirective, ListEntryChatComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="entry-details" aria-labelledby="entry-details-title">
      <header>
        <button type="button" [attr.aria-label]="'lists.entry.back' | transloco" (click)="closed.emit()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
        </button>
        <h2 id="entry-details-title">{{ 'lists.entry.heading' | transloco }}</h2>
      </header>

      <div class="entry-details-content">
        <div class="entry-name-editor">
          <button
            class="details-toggle"
            type="button"
            [class.done]="entry().done"
            [attr.aria-label]="(entry().done ? 'lists.row.markUndone' : 'lists.row.markDone') | transloco: { name: entry().name }"
            [attr.aria-pressed]="entry().done"
            [disabled]="readonly()"
            (click)="entryChange.emit({ done: !entry().done })"
          ><i aria-hidden="true"></i></button>
          <!-- Wraps a long name instead of scrolling it sideways; Enter still saves it, as one line. -->
          <textarea
            appAutoGrow
            appCommitOnEnter
            rows="1"
            [attr.aria-label]="'lists.entry.name' | transloco"
            maxlength="200"
            [value]="entry().name"
            [disabled]="readonly()"
            (change)="rename($any($event.target))"
          ></textarea>
        </div>

        <section class="detail-fields">
          <div class="detail-field">
            <span>{{ 'lists.entry.inList' | transloco }}</span>
            <strong>{{ listTitle() }}</strong>
          </div>
          <div class="detail-field">
            <span>{{ 'lists.entry.section' | transloco }}</span>
            <strong>{{ sectionName() }}</strong>
          </div>
          <div class="detail-field two-line">
            <span>{{ 'lists.entry.addedBy' | transloco }}</span>
            <strong>{{ entry().addedBy ?? ('lists.entry.deletedAccount' | transloco) }}</strong>
            <small>{{ addedAt() }}</small>
          </div>
          <label class="detail-field">
            <span>{{ 'lists.entry.assignedTo' | transloco }}</span>
            <select class="choice-select" [disabled]="readonly()" (change)="entryChange.emit({ assignedTo: $any($event.target).value || null })">
              <option value="" [selected]="!entry().assignedTo">{{ 'lists.entry.unassigned' | transloco }}</option>
              @for (member of members(); track member.id) {
                <option [value]="member.id" [selected]="member.id === entry().assignedTo">{{ member.name }}</option>
              }
            </select>
          </label>
          <label class="detail-field">
            <span>{{ 'lists.entry.reminder' | transloco }}</span>
            <input
              type="datetime-local"
              [value]="entry().reminder ?? ''"
              [disabled]="readonly()"
              (change)="entryChange.emit({ reminder: $any($event.target).value || null })"
            />
          </label>
          <label class="detail-notes">
            <span>{{ 'lists.entry.notes' | transloco }}</span>
            <!-- A short note: it grows with what is written, the talk goes in the chat below. -->
            <textarea
              appAutoGrow
              rows="1"
              maxlength="2000"
              [placeholder]="'lists.entry.notesPlaceholder' | transloco"
              [value]="entry().notes"
              [disabled]="readonly()"
              (change)="entryChange.emit({ notes: $any($event.target).value })"
            ></textarea>
          </label>
        </section>

        <app-list-entry-chat
          [listId]="listId()"
          [entryId]="entry().id"
          [commentCount]="entry().commentCount"
          [isOwner]="isOwner()"
        />
      </div>
    </section>
  `,
  styles: `:host { display: contents; }`,
})
export class ListEntryDetailsComponent {
  readonly entry = input.required<ListEntry>();
  readonly listId = input.required<string>();
  /** The list's owner, who can remove any message of the chat. */
  readonly isOwner = input(false);
  readonly listTitle = input.required<string>();
  readonly sectionName = input.required<string>();
  /** People the entry can be assigned to. */
  readonly members = input<readonly ListMember[]>([]);
  readonly readonly = input(false);

  readonly entryChange = output<UpdateEntryRequest>();
  readonly closed = output<void>();

  readonly addedAt = computed(() =>
    new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(this.entry().addedAt)),
  );

  /** A blank name is refused: the field goes back to the saved one. */
  rename(field: HTMLTextAreaElement): void {
    // A pasted name may hold line breaks: an entry's name is one line. Split and trim rather than
    // /\s*\n\s*/, whose overlapping \s and \n backtrack quadratically on long whitespace runs.
    const name = field.value.split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
    if (name) {
      this.entryChange.emit({ name });
    } else {
      field.value = this.entry().name;
    }
  }
}
