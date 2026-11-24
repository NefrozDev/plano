import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Observable, defer, finalize } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { ClipboardService } from '../../../core/browser/clipboard.service';
import { BlocksStore } from '../../../core/friends/blocks.store';
import { httpErrorMessage } from '../../../core/http/http-error-message';
import { CountPipe, t } from '../../../core/i18n/translate';
import { GroupDetails, GroupMember } from '../../../core/groups/group.models';
import { GroupsService } from '../../../core/groups/groups.service';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { UserAvatarComponent } from '../../../shared/ui/user-avatar.component';
import { ModalDialogComponent } from '../../../shared/ui/modal-dialog.component';
import { ToastComponent } from '../../../shared/ui/toast.component';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

type GroupDialog = 'rename' | 'danger';

/** One group (`/groups/:groupId`): invite code, members, and owner or member actions. */
@Component({
  selector: 'app-group-detail',
  imports: [
    CountPipe,
    TranslocoPipe,
    UserAvatarComponent,
    PageHeaderComponent,
    ModalDialogComponent,
    ReactiveFormsModule,
    RouterLink,
    ToastComponent,
  ],
  templateUrl: './group-detail.component.html',
  styleUrl: '../groups.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GroupDetailComponent implements OnInit {
  private readonly formBuilder = inject(FormBuilder);
  private readonly groups = inject(GroupsService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly clipboard = inject(ClipboardService);
  private readonly blocks = inject(BlocksStore);
  private readonly groupId = inject(ActivatedRoute).snapshot.paramMap.get('groupId') ?? '';
  private copiedTimer?: ReturnType<typeof setTimeout>;

  readonly renameForm = this.formBuilder.nonNullable.group({
    name: [
      '',
      [Validators.required, Validators.minLength(2), Validators.maxLength(80)],
    ],
  });

  readonly group = signal<GroupDetails | null>(null);
  readonly loading = signal(true);
  /** Open management modal: rename, or delete/leave depending on the role. */
  readonly dialog = signal<GroupDialog | null>(null);
  readonly submissionError = signal('');
  readonly actionMessage = signal('');
  readonly busyAction = signal('');
  readonly linkCopied = signal(false);
  readonly isOwner = computed(() => this.group()?.role === 'owner');
  readonly currentUserId = computed(() => this.auth.user()?.id ?? '');

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.copiedTimer));
  }

  ngOnInit(): void {
    this.loadGroup();
  }

  loadGroup(): void {
    this.loading.set(true);
    this.submissionError.set('');
    this.groups
      .get(this.groupId)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (group) => this.setGroup(group),
        error: (error: unknown) =>
          this.submissionError.set(this.errorMessage(error)),
      });
  }

  openDialog(dialog: GroupDialog): void {
    this.clearFeedback();
    if (dialog === 'rename') {
      this.renameForm.reset({ name: this.group()?.name ?? '' });
    }
    this.dialog.set(dialog);
  }

  closeDialog(): void {
    this.dialog.set(null);
    this.submissionError.set('');
  }

  /** Back to the user's groups, in the Social tab. */
  back(): void {
    void this.router.navigate(['/social'], { queryParams: { tab: 'groups' } });
  }

  rename(): void {
    const name = this.normalizeControl(this.renameForm.controls.name);
    if (this.renameForm.invalid || this.busyAction()) {
      this.renameForm.markAllAsTouched();
      return;
    }
    this.runAction(
      'rename',
      this.groups.update(this.groupId, name),
      (group) => this.setGroup(group),
      t('groups.toast.renamed'),
    );
  }

  async copyInviteCode(): Promise<void> {
    const code = this.group()?.inviteCode;
    if (!code) return;
    if (!(await this.clipboard.copy(code))) {
      this.actionMessage.set(t('groups.toast.code', { code }));
      return;
    }
    this.linkCopied.set(true);
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.linkCopied.set(false), 1800);
  }

  async rotateInviteCode(): Promise<void> {
    const confirmed = await this.confirm.ask({
      heading: t('groups.confirm.rotateHeading'),
      message: t('groups.confirm.rotateMessage'),
      confirmLabel: t('groups.confirm.rotate'),
    });
    if (!confirmed) return;
    this.runAction(
      'rotate',
      this.groups.rotateInviteCode(this.groupId),
      (group) => this.setGroup(group),
      t('groups.toast.rotated'),
    );
  }

  async transferOwnership(member: GroupMember): Promise<void> {
    const confirmed = await this.confirm.ask({
      heading: t('groups.confirm.transferHeading'),
      message: t('groups.confirm.transferMessage', { name: this.memberName(member) }),
      confirmLabel: t('groups.confirm.transfer'),
    });
    if (!confirmed) return;
    this.runAction(
      `transfer-${member.id}`,
      this.groups.transferOwnership(this.groupId, member.id),
      (group) => this.setGroup(group),
      t('groups.toast.transferred'),
    );
  }

  async removeMember(member: GroupMember): Promise<void> {
    const confirmed = await this.confirm.ask({
      heading: t('groups.confirm.removeHeading'),
      message: t('groups.confirm.removeMessage', { name: this.memberName(member) }),
      confirmLabel: t('groups.remove'),
      tone: 'danger',
    });
    if (!confirmed) return;
    this.runAction(
      `remove-${member.id}`,
      this.groups.removeMember(this.groupId, member.id),
      () =>
        this.group.update((group) =>
          group ? { ...group, members: group.members.filter(({ id }) => id !== member.id) } : null,
        ),
      t('groups.toast.removed'),
    );
  }

  /** Anyone may block another member: both stay in the group, hidden from each other. */
  async blockMember(member: GroupMember): Promise<void> {
    const name = this.memberName(member);
    const confirmed = await this.confirm.ask({
      heading: t('blocks.confirm.heading', { name }),
      message: t('blocks.confirm.message'),
      confirmLabel: t('blocks.blockShort'),
      tone: 'danger',
    });
    if (!confirmed) return;
    this.runAction(
      `block-${member.id}`,
      defer(() => this.blocks.block(member)),
      () =>
        this.group.update((group) =>
          group ? { ...group, members: group.members.filter(({ id }) => id !== member.id) } : null,
        ),
      t('blocks.done', { name }),
    );
  }

  leaveGroup(): void {
    this.runAction('leave', this.groups.leave(this.groupId), () => this.back());
  }

  deleteGroup(): void {
    this.runAction('delete', this.groups.delete(this.groupId), () => this.back());
  }

  memberName(member: GroupMember): string {
    return `${member.firstName} ${member.lastName}`.trim() || member.username;
  }

  private setGroup(group: GroupDetails): void {
    this.group.set(group);
    this.renameForm.controls.name.setValue(group.name);
  }

  /**
   * Runs one server action at a time: `busyAction` names it for the buttons,
   * success closes any dialog and shows `successMessage`, failure shows the error.
   */
  private runAction<T>(
    action: string,
    request: Observable<T>,
    onSuccess: (result: T) => void,
    successMessage = '',
  ): void {
    this.clearFeedback();
    this.busyAction.set(action);
    request.pipe(finalize(() => this.busyAction.set(''))).subscribe({
      next: (result) => {
        onSuccess(result);
        this.dialog.set(null);
        this.actionMessage.set(successMessage);
      },
      error: (error: unknown) =>
        this.submissionError.set(this.errorMessage(error)),
    });
  }

  private errorMessage(error: unknown): string {
    return httpErrorMessage(error, {
      useServerCode: true,
      fallback: t('groups.failed'),
    });
  }

  /** Writes the cleaned value back so validators and the field show what is sent. */
  private normalizeControl(
    control: FormControl<string>,
    normalize: (value: string) => string = (value) => value.trim(),
  ): string {
    const value = normalize(control.value);
    control.setValue(value, { emitEvent: false });
    control.updateValueAndValidity({ emitEvent: false });
    return value;
  }

  private clearFeedback(): void {
    this.submissionError.set('');
    this.actionMessage.set('');
  }
}
