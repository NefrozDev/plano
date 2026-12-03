
import { ChangeDetectionStrategy, Component, Signal, computed, inject, signal, DOCUMENT } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ListEntry, ListSection, UpdateEntryRequest } from '@plano/common';
import { t, tCount } from '../../../core/i18n/translate';
import { toPerson } from '../../../core/people/people';
import { AutoGrowDirective } from '../../../shared/ui/auto-grow.directive';
import { AutofocusDirective } from '../../../shared/ui/autofocus.directive';
import { AvatarStackComponent } from '../../../shared/ui/avatar-stack.component';
import { BottomNavComponent } from '../../../shared/ui/bottom-nav.component';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { HomePinButtonComponent, pinnedMessage } from '../../../shared/ui/home-pin-button.component';
import { ToastComponent } from '../../../shared/ui/toast.component';
import { ListsStore } from '../lists.store';
import { ListEditorComponent, ListEdits } from './list-editor.component';
import { ListEntryDetailsComponent } from './list-entry-details.component';
import { ListEntryRowComponent } from './list-entry-row.component';
import { EntryRef } from './list-options';
import { ListSectionCreatorComponent, NewSection } from './list-section-creator.component';
import { ListSectionHeaderComponent } from './list-section-header.component';
import { ListSharingPanelComponent } from './list-sharing-panel.component';
import { readNotificationsWhileOpen } from '../../../core/notifications/notifications.store';
import { mediaQuery } from '../../../core/browser/media-query';

/** What the template shows for a section, given the display settings. */
export interface SectionView {
  section: ListSection;
  completed: number;
  progress: number;
  collapsed: boolean;
  entries: readonly ListEntry[];
}

function percent(part: number, whole: number): number {
  return whole ? (part / whole) * 100 : 0;
}

/**
 * Container for one list: loads it through ListsStore, keeps only screen
 * state (open panels, collapsed sections, selection, drag) and delegates the
 * rest to the entry row, editor, section creator, entry details and sharing
 * panel. What can be changed follows the user's role on the list.
 */
@Component({
  selector: 'app-list-detail',
  imports: [
    TranslocoPipe,
    RouterLink,
    AutofocusDirective,
    AutoGrowDirective,
    AvatarStackComponent,
    BottomNavComponent,
    ListEditorComponent,
    ListEntryDetailsComponent,
    ListEntryRowComponent,
    ListSectionCreatorComponent,
    ListSectionHeaderComponent,
    ListSharingPanelComponent,
    ToastComponent,
    HomePinButtonComponent,
  ],
  templateUrl: './list-detail.component.html',
  styleUrl: './list-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(pointermove)': 'moveDrag($event)',
    '(pointerup)': 'endDrag()',
    '(pointercancel)': 'endDrag()',
    '[class.entry-aside]': 'entryAside()',
  },
})
export class ListDetailComponent {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  readonly store = inject(ListsStore);
  private readonly listId: string;
  /** Entries others added since the user last looked, marked until they leave. */
  readonly news: Signal<ReadonlySet<string>>;

  /** The open list, once loaded (never a previously opened one). */
  readonly list = computed(() => {
    const detail = this.store.detail();
    return detail?.id === this.listId ? detail : null;
  });
  readonly notFound = signal(false);
  readonly canEdit = computed(() => !!this.list() && this.list()?.role !== 'viewer');
  readonly isOwner = computed(() => this.list()?.role === 'owner');
  readonly renamingTitle = signal(false);
  readonly titleDraft = signal('');
  readonly people = computed(() => (this.list()?.members ?? []).map(toPerson));
  readonly progress = computed(() => percent(this.list()?.completed ?? 0, this.list()?.total ?? 0));

  /** Ids of the sections shown as a one-line summary. */
  readonly collapsedSections = signal<readonly string[]>([]);
  readonly sectionViews = computed<readonly SectionView[]>(() => {
    const settings = this.store.settings();
    const list = this.list();
    if (!settings || !list) return [];
    const collapsed = this.collapsedSections();
    return list.sections.map((section) => {
      const completed = section.entries.filter((entry) => entry.done).length;
      const visible = section.entries.filter((entry) => settings.showCompleted || !entry.done);
      return {
        section,
        completed,
        progress: percent(completed, section.entries.length),
        collapsed: collapsed.includes(section.id),
        entries: settings.completedLast
          ? [...visible].sort((first, second) => Number(first.done) - Number(second.done))
          : visible,
      };
    });
  });

  /** Confirms pinning, as the home page is out of sight. */
  readonly pinNotice = signal('');
  readonly listEditorOpen = signal(false);
  readonly sectionCreatorOpen = signal(false);
  readonly sharingOpen = signal(false);
  /** Sharing was opened from the editor: closing it goes back there. */
  private returnToEditor = false;
  /** Section whose "new entry" input is shown. */
  readonly addingTo = signal<string | null>(null);
  readonly newEntryValue = signal('');
  readonly selected = signal<EntryRef | null>(null);
  readonly dragged = signal<EntryRef | null>(null);
  readonly draggedSection = signal<string | null>(null);
  /** Whether the current drag reordered anything, i.e. needs saving. */
  private dragMoved = false;
  /**
   * A wide window keeps the list beside the open entry (`entry-aside`, styles.scss):
   * the window must hold the side bar, the list and the panel.
   */
  private readonly wide = mediaQuery('(min-width: 1200px)');
  readonly entryAside = computed(() => !!this.activeEntry() && this.wide());
  /** The editor or sharing panel covers the whole list; so does an entry, unless beside it. */
  readonly covered = computed(
    () => (!!this.activeEntry() && !this.wide()) || this.listEditorOpen() || this.sharingOpen(),
  );
  readonly activeEntry = computed(() => {
    const ref = this.selected();
    const section = this.list()?.sections.find(({ id }) => id === ref?.sectionId);
    const entry = section?.entries.find(({ id }) => id === ref?.entryId);
    return section && entry ? { section, entry } : null;
  });

  constructor() {
    const route = inject(ActivatedRoute).snapshot;
    this.listId = route.paramMap.get('listId') ?? '';
    this.news = readNotificationsWhileOpen('lists', () => this.listId);
    const openEditor = route.queryParamMap.has('edit');
    // A chat notification opens its entry.
    const entryToOpen = route.queryParamMap.get('entry');
    void this.store.open(this.listId).then((found) => {
      this.notFound.set(!found);
      // Sections with everything checked open folded, as they fold when their last item is checked.
      this.collapsedSections.set(
        (this.list()?.sections ?? [])
          .filter(({ entries }) => entries.length && entries.every(({ done }) => done))
          .map(({ id }) => id),
      );
      // A list created from the overview opens straight in its editor.
      if (found && openEditor && this.isOwner()) this.listEditorOpen.set(true);
      const section = this.list()?.sections.find(({ entries }) => entries.some(({ id }) => id === entryToOpen));
      if (section && entryToOpen) this.openEntry(section.id, entryToOpen);
    });
  }

  toggleSection(sectionId: string): void {
    this.collapsedSections.update((sections) =>
      sections.includes(sectionId)
        ? sections.filter((id) => id !== sectionId)
        : [...sections, sectionId],
    );
  }

  /** Completing the last entry of a section folds it away. */
  async toggleEntry(sectionId: string, entry: ListEntry): Promise<void> {
    if (!(await this.store.toggleEntry(entry))) return;
    const section = this.list()?.sections.find(({ id }) => id === sectionId);
    // A section emptied by removing checked items stays open, ready for new ones.
    if (
      section?.entries.length &&
      section.entries.every(({ done }) => done) &&
      !this.collapsedSections().includes(sectionId)
    ) {
      this.collapsedSections.update((sections) => [...sections, sectionId]);
    }
  }

  beginAdding(sectionId: string): void {
    this.newEntryValue.set('');
    this.addingTo.set(sectionId);
  }

  /** Also runs on blur, which can come late from a section that is no longer edited. */
  finishAdding(sectionId: string): void {
    if (this.addingTo() !== sectionId) return;
    // A pasted line break becomes a space: an item is one line of text.
    const name = this.newEntryValue()
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' ');
    this.cancelAdding();
    if (name) void this.store.addEntry(sectionId, name);
  }

  cancelAdding(): void {
    this.addingTo.set(null);
    this.newEntryValue.set('');
  }

  /** Pins the list to the user's own home page, or unpins it. */
  async setOnHome(onHome: boolean): Promise<void> {
    if (await this.store.setOnHome(onHome)) this.pinNotice.set(t(pinnedMessage('list', onHome)));
  }

  /** The owner renames the list from its title, without the settings panel. */
  startRenaming(): void {
    const list = this.list();
    if (!list || !this.isOwner()) return;
    this.titleDraft.set(list.name);
    this.renamingTitle.set(true);
  }

  /** Enter and blur both land here: the second call finds renaming already over. */
  commitTitle(): void {
    if (!this.renamingTitle()) return;
    this.renamingTitle.set(false);
    const name = this.titleDraft().trim();
    if (name && name !== this.list()?.name) void this.store.updateList({ name });
  }

  openListEditor(): void {
    this.listEditorOpen.set(true);
  }

  async saveList(edits: ListEdits): Promise<void> {
    if (await this.store.updateList(edits)) this.listEditorOpen.set(false);
  }

  async deleteList(): Promise<void> {
    const confirmed = await this.confirm.ask({
      heading: t('lists.confirm.deleteListHeading'),
      message: t('lists.confirm.deleteList', { name: this.list()?.name ?? '' }),
      confirmLabel: t('lists.confirm.delete'),
      tone: 'danger',
    });
    if (confirmed && (await this.store.deleteList())) {
      void this.router.navigateByUrl('/lists');
    }
  }

  /**
   * Saves the editor's drafts first (a new list would otherwise keep its
   * placeholder name), then shows the sharing panel and comes back to the
   * editor once it closes.
   */
  async openSharingFromEditor(edits: ListEdits): Promise<void> {
    if (!(await this.store.updateList(edits))) return;
    this.listEditorOpen.set(false);
    this.returnToEditor = true;
    this.sharingOpen.set(true);
  }

  closeSharing(): void {
    this.sharingOpen.set(false);
    if (this.returnToEditor) this.listEditorOpen.set(true);
    this.returnToEditor = false;
  }

  openSectionCreator(): void {
    this.sectionCreatorOpen.set(true);
  }

  async addSection({ name, color }: NewSection): Promise<void> {
    if (await this.store.addSection(name, color)) this.sectionCreatorOpen.set(false);
  }

  openEntry(sectionId: string, entryId: string): void {
    this.selected.set({ sectionId, entryId });
  }

  updateActiveEntry(changes: UpdateEntryRequest): void {
    const ref = this.selected();
    if (ref) void this.store.updateEntry(ref.entryId, changes);
  }

  renameSection(sectionId: string, name: string): void {
    void this.store.updateSection(sectionId, { name });
  }

  recolourSection(sectionId: string, color: string): void {
    void this.store.updateSection(sectionId, { color });
  }

  /** Always confirmed, whatever the settings: every entry of the section goes with it. */
  async requestDeleteSection(section: ListSection): Promise<void> {
    const count = section.entries.length;
    const confirmed = await this.confirm.ask({
      heading: t('lists.confirm.deleteSectionHeading'),
      message: count
        ? tCount('lists.confirm.deleteSectionWithEntries', count, { name: section.name })
        : t('lists.confirm.deleteEmptySection', { name: section.name }),
      confirmLabel: t('lists.confirm.delete'),
      tone: 'danger',
    });
    if (confirmed) await this.store.removeSection(section.id);
  }

  async requestDeleteEntry(entry: ListEntry): Promise<void> {
    if (this.store.settings()?.confirmDelete ?? true) {
      const confirmed = await this.confirm.ask({
        heading: t('lists.confirm.deleteEntryHeading'),
        message: t('lists.confirm.deleteEntry', { name: entry.name }),
        confirmLabel: t('lists.confirm.delete'),
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    await this.store.removeEntry(entry.id);
  }

  startDrag(sectionId: string, entryId: string): void {
    this.dragMoved = false;
    this.dragged.set({ sectionId, entryId });
  }

  /** Starts dragging a section; a pointer event comes from a collapsed section's own handle. */
  startSectionDrag(sectionId: string, event?: PointerEvent): void {
    if (event) {
      event.preventDefault();
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    }
    this.dragMoved = false;
    this.draggedSection.set(sectionId);
  }

  /**
   * Moves the dragged entry onto the row under the pointer, in its section or
   * another one; over another section but no row (its title, an empty or
   * folded section), to the end of it.
   */
  moveDrag(event: PointerEvent): void {
    if (this.draggedSection()) {
      this.moveSectionDrag(event);
      return;
    }
    const source = this.dragged();
    if (!source) return;
    event.preventDefault();
    const under = this.document.elementFromPoint(event.clientX, event.clientY);
    const row = under?.closest<HTMLElement>('.entry');
    const targetEntryId = row?.dataset['entryId'] ?? null;
    const targetSectionId = row?.dataset['sectionId'] ?? under?.closest<HTMLElement>('.section-block')?.dataset['sectionId'];
    if (!targetSectionId || targetEntryId === source.entryId) return;
    if (targetSectionId === source.sectionId) {
      if (!targetEntryId) return;
      this.store.moveEntry(source.sectionId, source.entryId, targetEntryId);
    } else {
      this.store.moveEntryToSection(source.sectionId, source.entryId, targetSectionId, targetEntryId);
      const moved = { sectionId: targetSectionId, entryId: source.entryId };
      this.dragged.set(moved);
      // An entry open beside the list follows it.
      if (this.selected()?.entryId === source.entryId) this.selected.set(moved);
    }
    this.dragMoved = true;
  }

  /** Saves the new order once, on drop. */
  endDrag(): void {
    if (this.draggedSection()) {
      this.draggedSection.set(null);
      if (this.dragMoved) void this.store.saveSectionOrder();
      return;
    }
    const source = this.dragged();
    if (!source) return;
    this.dragged.set(null);
    // The section it ended in: its order brings the entry in on the server.
    if (this.dragMoved) void this.store.saveOrder(source.sectionId);
  }

  /** Moves the dragged section onto the section under the pointer, collapsed or open. */
  private moveSectionDrag(event: PointerEvent): void {
    event.preventDefault();
    const sourceId = this.draggedSection();
    const targetId = this.document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('.section-block')?.dataset['sectionId'];
    if (!sourceId || !targetId || targetId === sourceId) return;
    this.store.moveSection(sourceId, targetId);
    this.dragMoved = true;
  }
}
