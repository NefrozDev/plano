import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/user.entity';
import { ListEntry } from './list-entry.entity';

/** A message in an entry's chat: only those who can open the list can read it. */
@Entity({ name: 'list_entry_comments' })
@Index('IDX_list_entry_comments_entry', ['entryId', 'createdAt'])
export class ListEntryComment {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id!: string;

  @Column({ type: 'varchar', length: 36 })
  entryId!: string;

  @ManyToOne(() => ListEntry, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'entryId',
    foreignKeyConstraintName: 'FK_list_entry_comments_entry',
  })
  entry!: ListEntry;

  /** Null once that user's account is deleted. */
  @Column({ type: 'varchar', length: 36, nullable: true })
  authorId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'authorId',
    foreignKeyConstraintName: 'FK_list_entry_comments_author',
  })
  author!: User | null;

  @Column({ type: 'varchar', length: 1000 })
  body!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
