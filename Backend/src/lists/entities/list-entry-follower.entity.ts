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
 * Whether a person is told of new messages in an entry's chat. Adding the entry,
 * being assigned it or writing in it creates the row; `following: false` keeps
 * an unsubscription, so being assigned again does not undo it. No row: not told.
 */
@Entity({ name: 'list_entry_followers' })
@Index('IDX_list_entry_followers_user', ['userId'])
export class ListEntryFollower {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  entryId!: string;

  @ManyToOne(() => ListEntry, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'entryId',
    foreignKeyConstraintName: 'FK_list_entry_followers_entry',
  })
  entry!: ListEntry;

  @PrimaryColumn({ type: 'varchar', length: 36 })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_list_entry_followers_user',
  })
  user!: User;

  @Column({ type: 'boolean' })
  following!: boolean;
}
