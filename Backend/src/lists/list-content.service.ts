import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  ListEntry as ListEntryResponse,
  ListSection as ListSectionResponse,
} from '@plano/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In, Not } from 'typeorm';
import { DatabaseWriteLockService } from '../database/database-write-lock.service';
import type {
  CreateEntryDto,
  CreateSectionDto,
  ReorderEntriesDto,
  ReorderSectionsDto,
  UpdateEntryDto,
  UpdateSectionDto,
} from './dto/section-entry.dto';
import { sentFields } from './dto/validation';
import { followUnlessChosen } from './entry-followers';
import { ListEntry } from './entities/list-entry.entity';
import { ListMember } from './entities/list-member.entity';
import { ListSection } from './entities/list-section.entity';
import { List } from './entities/list.entity';
import { ListAccessService } from './list-access.service';
import { ListChangesService } from './list-changes.service';
import { toEntryResponse, toSectionResponse } from './list.mapper';
import { errorCode } from '../errors/error-code';

/** True when `ids` names every row exactly once, in any order. */
function isPermutation(ids: string[], rows: { id: string }[]): boolean {
  const current = new Set(rows.map(({ id }) => id));
  return (
    ids.length === current.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => current.has(id))
  );
}

/** Sections and entries: anyone who can edit the list (owner and editors). */
@Injectable()
export class ListContentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly writeLock: DatabaseWriteLockService,
    private readonly access: ListAccessService,
    private readonly changes: ListChangesService,
  ) {}

  async addSection(
    listId: string,
    userId: string,
    details: CreateSectionDto,
  ): Promise<ListSectionResponse> {
    return this.inTransaction(listId, userId, async (manager) => {
      const section = await manager.save(
        manager.create(ListSection, {
          id: randomUUID(),
          listId,
          name: details.name,
          color: details.color,
          position: await manager.count(ListSection, { where: { listId } }),
        }),
      );
      return toSectionResponse(section, []);
    });
  }

  /** Renames or recolours a section: only the fields sent change. */
  async updateSection(
    listId: string,
    sectionId: string,
    userId: string,
    details: UpdateSectionDto,
  ): Promise<void> {
    await this.inTransaction(listId, userId, async (manager) => {
      const section = await this.requireSection(manager, listId, sectionId);
      Object.assign(section, sentFields(details));
      await manager.save(section);
    });
  }

  /** Deletes the section and, through the foreign key cascade, its entries. */
  async removeSection(
    listId: string,
    sectionId: string,
    userId: string,
  ): Promise<void> {
    await this.inTransaction(listId, userId, async (manager) => {
      await this.requireSection(manager, listId, sectionId);
      await manager.delete(ListSection, { id: sectionId });
      // New sections take `count` as their position: close the gap so they
      // never share a position with an existing one.
      const remaining = await manager.find(ListSection, {
        where: { listId },
        order: { position: 'ASC' },
      });
      remaining.forEach((section, index) => {
        section.position = index;
      });
      await manager.save(remaining);
    });
  }

  /** Takes every section id of the list exactly once, in the new order. */
  async reorderSections(
    listId: string,
    userId: string,
    { sectionIds }: ReorderSectionsDto,
  ): Promise<void> {
    await this.inTransaction(listId, userId, async (manager) => {
      const sections = await manager.find(ListSection, { where: { listId } });
      if (!isPermutation(sectionIds, sections)) {
        throw new BadRequestException(
          'The order must contain each section of the list exactly once.',
          errorCode('lists.sectionOrderInvalid'),
        );
      }
      for (const section of sections) {
        section.position = sectionIds.indexOf(section.id);
      }
      await manager.save(sections);
    });
  }

  async addEntry(
    listId: string,
    sectionId: string,
    userId: string,
    details: CreateEntryDto,
  ): Promise<ListEntryResponse> {
    let addedTo: List | undefined;
    const entry = await this.inTransaction(
      listId,
      userId,
      async (manager, list) => {
        addedTo = list;
        await this.requireSection(manager, listId, sectionId);
        const entry = await manager.save(
          manager.create(ListEntry, {
            id: randomUUID(),
            listId,
            sectionId,
            name: details.name,
            addedByUserId: userId,
            position: await manager.count(ListEntry, { where: { sectionId } }),
          }),
        );
        await followUnlessChosen(manager, entry.id, [userId]);
        return this.toResponse(manager, entry.id);
      },
    );
    if (addedTo) await this.changes.entriesAdded(addedTo, userId, entry.id);
    return entry;
  }

  async updateEntry(
    listId: string,
    entryId: string,
    userId: string,
    changes: UpdateEntryDto,
  ): Promise<ListEntryResponse> {
    return this.inTransaction(listId, userId, async (manager, list) => {
      const entry = await this.requireEntry(manager, listId, entryId);
      const { assignedTo, ...fields } = sentFields(changes);
      if (assignedTo !== undefined) {
        if (assignedTo !== null) {
          await this.requireListMember(manager, list, assignedTo);
        }
        entry.assignedToUserId = assignedTo;
        if (assignedTo)
          await followUnlessChosen(manager, entry.id, [assignedTo]);
      }
      Object.assign(entry, fields);
      await manager.save(entry);
      return this.toResponse(manager, entry.id);
    });
  }

  async removeEntry(
    listId: string,
    entryId: string,
    userId: string,
  ): Promise<void> {
    await this.inTransaction(listId, userId, async (manager) => {
      const entry = await this.requireEntry(manager, listId, entryId);
      await manager.delete(ListEntry, { id: entry.id });
    });
  }

  /** Rewrites the order of a section: the request must list each of its entries once. */
  async reorderEntries(
    listId: string,
    sectionId: string,
    userId: string,
    { entryIds }: ReorderEntriesDto,
  ): Promise<void> {
    await this.inTransaction(listId, userId, async (manager) => {
      await this.requireSection(manager, listId, sectionId);
      const entries = await manager.find(ListEntry, { where: { sectionId } });
      // Ids not yet in the section are items dragged in from another section of this list.
      const own = new Set(entries.map(({ id }) => id));
      const incoming = await manager.find(ListEntry, {
        where: {
          listId,
          sectionId: Not(sectionId),
          id: In(entryIds.filter((id) => !own.has(id))),
        },
      });
      if (!isPermutation(entryIds, [...entries, ...incoming])) {
        throw new BadRequestException(
          'The order must contain each item of the section exactly once, and may bring items of other sections of the list.',
          errorCode('lists.entryOrderInvalid'),
        );
      }
      const left = new Set(incoming.map((entry) => entry.sectionId));
      for (const entry of [...entries, ...incoming]) {
        entry.sectionId = sectionId;
        entry.position = entryIds.indexOf(entry.id);
      }
      await manager.save([...entries, ...incoming]);
      // The sections they left close their gaps.
      for (const leftId of left) {
        const rest = await manager.find(ListEntry, {
          where: { sectionId: leftId },
          order: { position: 'ASC' },
        });
        rest.forEach((entry, position) => (entry.position = position));
        await manager.save(rest);
      }
    });
  }

  private async inTransaction<T>(
    listId: string,
    userId: string,
    operation: (manager: EntityManager, list: List) => Promise<T>,
  ): Promise<T> {
    const result = await this.writeLock.runExclusive(() =>
      this.dataSource.transaction(async (manager) => {
        const { list } = await this.access.require(
          listId,
          userId,
          'edit',
          manager,
        );
        return operation(manager, list);
      }),
    );
    await this.changes.changed(listId, userId);
    return result;
  }

  private async requireSection(
    manager: EntityManager,
    listId: string,
    sectionId: string,
  ): Promise<ListSection> {
    const section = await manager.findOne(ListSection, {
      where: { id: sectionId, listId },
    });
    if (!section)
      throw new NotFoundException(
        'Section not found.',
        errorCode('lists.sectionNotFound'),
      );
    return section;
  }

  private async requireEntry(
    manager: EntityManager,
    listId: string,
    entryId: string,
  ): Promise<ListEntry> {
    const entry = await manager.findOne(ListEntry, {
      where: { id: entryId, listId },
    });
    if (!entry)
      throw new NotFoundException(
        'Item not found.',
        errorCode('lists.entryNotFound'),
      );
    return entry;
  }

  /** Entries can only be assigned to people who can see the list. */
  private async requireListMember(
    manager: EntityManager,
    list: List,
    userId: string,
  ): Promise<void> {
    const isMember =
      list.ownerId === userId ||
      !!(await manager.findOne(ListMember, {
        where: { listId: list.id, userId },
      }));
    if (!isMember) {
      throw new BadRequestException(
        'An item can only be assigned to a member of the list.',
        errorCode('lists.assigneeNotMember'),
      );
    }
  }

  private async toResponse(
    manager: EntityManager,
    entryId: string,
  ): Promise<ListEntryResponse> {
    return toEntryResponse(
      await manager.findOneOrFail(ListEntry, {
        where: { id: entryId },
        relations: { addedBy: true },
      }),
    );
  }
}
