import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { t, tCount } from '../../../../core/i18n/translate';
import { toPerson } from '../../../../core/people/people';
import { AvatarStackComponent } from '../../../../shared/ui/avatar-stack.component';
import { CommitOnEnterDirective } from '../../../../shared/ui/commit-on-enter.directive';
import { ToastComponent } from '../../../../shared/ui/toast.component';
import type {
  DueReminder,
  ObjectiveDetail,
  ObjectiveRecurrence,
  ObjectiveReminder,
  ObjectiveSummary,
} from '@plano/common';
import { daysBetween, formatShortDate, toIsoDate } from '../../../../core/time/dates';
import {
  DUE_REMINDER_LABELS,
  dueCaption,
  formatNumber,
  longestStreak,
  objectiveReminderLabel,
  objectiveTint,
  progressText,
  sharingLabel,
  timelapseView,
  weekdayNames,
} from '../../objective.utils';
import { ObjectivesStore } from '../../objectives.store';
import { DragReorder } from '../../ui/drag-reorder';
import type { ObjectiveCardView } from '../../ui/objective-card.component';
import { ObjectiveSwipeCardComponent } from '../../ui/objective-swipe-card.component';
import { ObjectiveListsComponent } from './objective-lists.component';
import { ObjectiveIconComponent } from '../../ui/objective-icon.component';
import { TimelapseBarComponent } from '../../ui/timelapse-bar.component';
import { ObjectiveContext } from '../objective-context';

const RECURRENCE_LABELS: Readonly<Record<ObjectiveRecurrence, string>> = {
  none: '',
  weekly: 'objectives.summary.repeatsWeekly',
  monthly: 'objectives.summary.repeatsMonthly',
  yearly: 'objectives.summary.repeatsYearly',
};

type EditableRow = 'description' | 'plan' | 'reminder';

interface StatTile {
  value: string;
  label: string;
}

@Component({
  selector: 'app-objective-summary',
  imports: [
    CommitOnEnterDirective,
    RouterLink,
    TranslocoPipe,
    AvatarStackComponent,
    ObjectiveIconComponent,
    ObjectiveListsComponent,
    ObjectiveSwipeCardComponent,
    ToastComponent,
    TimelapseBarComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './objective-summary.component.html',
  styleUrl: './objective-summary.component.scss',
  host: {
    '(pointermove)': 'drag.over($event)',
    '(pointerup)': 'drag.end()',
    '(pointercancel)': 'drag.end()',
  },
})
export class ObjectiveSummaryComponent {
  private readonly store = inject(ObjectivesStore);

  /** Read by the detail layout to hide its own (duplicate) title. */
  readonly hidesHeaderTitle = true;
  readonly objective = inject(ObjectiveContext).objective;
  readonly editingTitle = signal(false);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  readonly openRow = signal<EditableRow | null>(null);
  readonly weekdays = computed(weekdayNames);
  readonly dueReminders = Object.entries(DUE_REMINDER_LABELS) as [DueReminder, string][];
  readonly drag = new DragReorder(
    inject(DOCUMENT),
    (element) => element?.closest<HTMLElement>('.child-item')?.dataset['childId'],
    (id, targetId) => this.store.moveChild(id, targetId),
    () => void this.store.saveChildOrder(),
  );
  /** The sub-objective being ticked, so a double tap sends one request. */
  readonly toggling = signal('');
  /** Why a sub-objective did not slide, or what was just added; empty when there is nothing to say. */
  readonly notice = signal('');
  /** Why the quick add refused its value; empty when it is fine. */
  readonly quickAddError = signal('');
  readonly adding = signal(false);

  readonly isOwner = computed(() => this.objective()?.role === 'owner');
  readonly canContribute = computed(() => {
    const role = this.objective()?.role;
    return role === 'owner' || role === 'contributor';
  });
  private readonly childIds = computed(() => this.objective()?.children.map(({ id }) => id) ?? []);

  readonly view = computed(() => {
    const objective = this.objective();
    if (!objective) return null;
    const { showPercentage, categoryColors } = this.store.settings();
    return {
      progressText: progressText(objective, showPercentage),
      tint: objectiveTint(objective.category, categoryColors),
      due: dueCaption(objective),
      timelapse: timelapseView(objective, this.store.today()),
      tiles: [...this.trackingTiles(objective), this.deadlineTile(objective)],
      reminder: objectiveReminderLabel(objective.reminder),
      dueReminder: t(DUE_REMINDER_LABELS[objective.dueReminder]),
      children: objective.children.map((child) => this.toCard(child)),
      people: objective.people.map(toPerson),
      contributions: this.contributions(objective),
      recurrence: objective.recurrence === 'none' ? '' : t(RECURRENCE_LABELS[objective.recurrence]),
      periods: objective.periods.map((period) => ({
        ...period,
        label: `${formatShortDate(period.startDate)} – ${formatShortDate(period.endDate)}`,
        result:
          period.percent === null
            ? t(period.completed ? 'objectives.timelapse.done' : 'objectives.summary.notDone')
            : t('objectives.percent', { percent: period.percent }),
      })),
    };
  });

  constructor() {
    effect(() => this.titleInput()?.nativeElement.focus());
  }

  toggleRow(row: EditableRow): void {
    this.openRow.update((open) => (open === row ? null : row));
  }

  saveTitle(value: string): void {
    // Enter/Escape remove the input, which can fire a trailing blur: ignore it.
    if (!this.editingTitle()) return;
    const objective = this.objective();
    const title = value.trim();
    if (objective && title && title !== objective.title) void this.store.update(objective.id, { title });
    this.editingTitle.set(false);
  }

  updateText(field: 'description' | 'plan', value: string): void {
    const objective = this.objective();
    if (objective) void this.store.update(objective.id, { [field]: value.trim() });
  }

  updateReminder(changes: Partial<ObjectiveReminder>): void {
    const objective = this.objective();
    if (objective) {
      void this.store.updatePreferences(objective.id, { reminder: { ...objective.reminder, ...changes } });
    }
  }

  updateDueReminder(dueReminder: DueReminder): void {
    const objective = this.objective();
    if (objective) void this.store.updatePreferences(objective.id, { dueReminder });
  }

  setProgress(percent: number): void {
    const objective = this.objective();
    if (objective) void this.store.setProgress(objective.id, percent);
  }

  /**
   * Adds a value to a figure objective (money saved, pages read) as done today,
   * without going through the calendar, which stays there for another day.
   */
  async quickAdd(valueInput: HTMLInputElement, noteInput: HTMLInputElement): Promise<void> {
    const objective = this.objective();
    if (!objective || this.adding()) return;
    const value = valueInput.valueAsNumber;
    if (!(value > 0)) {
      this.quickAddError.set(t('objectives.calendar.valueError'));
      valueInput.focus();
      return;
    }
    this.quickAddError.set('');
    this.adding.set(true);
    const added = await this.store.addSession(objective.id, {
      date: this.store.today(),
      status: 'done',
      label: noteInput.value.trim(),
      value,
    });
    this.adding.set(false);
    if (!added) return;
    valueInput.value = '';
    noteInput.value = '';
    const unit = objective.metric?.unit ?? '';
    this.notice.set(t('objectives.quickAdd.added', { value: `${formatNumber(value)} ${unit}`.trim() }));
  }

  toggleCompleted(): void {
    const objective = this.objective();
    if (objective) void this.store.setCompleted(objective.id, objective.status !== 'completed');
  }

  async toggleChild(child: ObjectiveSummary): Promise<void> {
    if (this.toggling()) return;
    this.toggling.set(child.id);
    await this.store.setChildCompleted(child.id, child.status !== 'completed');
    this.toggling.set('');
  }

  assign(userId: string): void {
    const objective = this.objective();
    if (objective) void this.store.update(objective.id, { assignedToUserId: userId || null });
  }

  moveChildWithKeyboard(id: string, event: KeyboardEvent): void {
    this.drag.keydown(id, event, this.childIds());
  }

  private toCard(child: ObjectiveSummary): ObjectiveCardView {
    const { showPercentage, categoryColors } = this.store.settings();
    return {
      objective: child,
      progressText: progressText(child, showPercentage),
      caption: dueCaption(child),
      tint: objectiveTint(child.category, categoryColors),
      timelapse: timelapseView(child, this.store.today()),
      sharing: sharingLabel(child),
    };
  }

  /** Each person's share, as soon as there is more than one person to compare. */
  private contributions(objective: ObjectiveDetail): { name: string; value: string; share: number }[] {
    if (objective.contributions.length < 2) return [];
    const unit = this.contributionUnit(objective);
    const top = Math.max(1, ...objective.contributions.map(({ value }) => value));
    return objective.contributions.map(({ person, value }) => ({
      name: person.name,
      value: `${formatNumber(value)} ${unit}`,
      share: Math.round((value / top) * 100),
    }));
  }

  private contributionUnit(objective: ObjectiveDetail): string {
    if (objective.completion === 'metric') return objective.metric?.unit ?? '';
    return t(objective.completion === 'habit' ? 'objectives.summary.daysShort' : 'objectives.summary.completedUnit');
  }

  private trackingTiles(objective: ObjectiveDetail): StatTile[] {
    switch (objective.completion) {
      case 'metric': {
        const metric = objective.metric;
        const periodStart = objective.periodStart ?? '';
        const done = objective.sessions.filter(
          (session) => session.status === 'done' && session.date >= periodStart,
        ).length;
        return [
          {
            value: `${formatNumber(objective.amount?.current ?? 0)} ${metric?.unit ?? ''}`,
            label: t(metric?.aggregation === 'max' ? 'objectives.stats.best' : 'objectives.summary.cumulated'),
          },
          { value: formatNumber(done), label: t('objectives.summary.sessions') },
        ];
      }
      case 'habit': {
        const mine = objective.checkIns
          .filter(({ userId }) => userId === this.store.currentUserId())
          .map(({ date }) => date);
        return [
          // The bar's own count: only the current period's days, as the server judges it.
          { value: formatNumber(objective.amount?.current ?? 0), label: t('objectives.habit.successes') },
          { value: `${formatNumber(longestStreak(mine))} ${t('objectives.summary.daysShort')}`, label: t('objectives.habit.bestStreak') },
        ];
      }
      case 'children':
        return [
          { value: `${objective.completedChildCount} / ${objective.childCount}`, label: t('objectives.statuses.completed') },
          { value: formatNumber(objective.childCount - objective.completedChildCount), label: t('objectives.summary.toDo') },
        ];
      case 'list':
        return [
          { value: `${objective.amount?.current ?? 0} / ${objective.amount?.target ?? 0}`, label: t('objectives.summary.checked') },
          { value: formatNumber(objective.lists.length), label: tCount('objectives.summary.lists', objective.lists.length) },
        ];
      case 'manual':
      case 'none':
        return [];
    }
  }

  private deadlineTile(objective: ObjectiveDetail): StatTile {
    if (objective.status === 'completed' && objective.completedAt) {
      return { value: t('objectives.timelapse.done'), label: formatShortDate(toIsoDate(new Date(objective.completedAt))) };
    }
    if (!objective.dueDate) return { value: '—', label: t('objectives.due.none') };
    const days = daysBetween(this.store.today(), objective.dueDate);
    return days >= 0
      ? { value: tCount('objectives.units.dayCount', days), label: t('objectives.summary.left') }
      : { value: tCount('objectives.units.dayCount', -days), label: t('objectives.summary.late') };
  }
}
