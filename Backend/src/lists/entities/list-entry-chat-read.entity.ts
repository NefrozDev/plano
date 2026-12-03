import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/user.entity';
import { ListEntry } from './list-entry.entity';

/**
 * When a person last opened an entry's chat: messages of others written after
 * it are new to them. Kept apart from `ListEntryFollower`, whose mere row is a
 * choice that being assigned the entry must not override.
 */
@Entity({ name: 'list_entry_chat_reads' })
@Index('IDX_list_entry_chat_reads_user', ['userId'])
export class ListEntryChatRead {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  entryId!: string;

  @ManyToOne(() => ListEntry, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'entryId',
    foreignKeyConstraintName: 'FK_list_entry_chat_reads_entry',
  })
  entry!: ListEntry;

  @PrimaryColumn({ type: 'varchar', length: 36 })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_list_entry_chat_reads_user',
  })
  user!: User;

  @Column({ type: 'timestamptz' })
  readAt!: Date;
}
