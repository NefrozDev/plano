import {
  Check,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../users/user.entity';

/**
 * `blockerId` blocked `blockedId`. Each side may block the other, so a pair can
 * have two rows; either one hides the two people from each other.
 */
@Entity({ name: 'user_blocks' })
@Check('CHK_user_blocks_not_self', '"blockerId" <> "blockedId"')
@Index('IDX_user_blocks_blocked', ['blockedId'])
export class UserBlock {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  blockerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'blockerId',
    foreignKeyConstraintName: 'FK_user_blocks_blocker',
  })
  blocker!: User;

  @PrimaryColumn({ type: 'varchar', length: 36 })
  blockedId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'blockedId',
    foreignKeyConstraintName: 'FK_user_blocks_blocked',
  })
  blocked!: User;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
