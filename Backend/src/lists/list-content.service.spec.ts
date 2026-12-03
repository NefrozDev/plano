import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { ListDetail } from '@plano/common';
import { ListEntry } from './entities/list-entry.entity';
import {
  createListsTestBed,
  type ListsTestBed,
} from './testing/lists-test-bed';

describe('ListContentService', () => {
  let bed: ListsTestBed;
  let list: ListDetail;
  let sectionId: string;

  beforeEach(async () => {
    bed = await createListsTestBed();
    list = await bed.lists.create(bed.ada, {
      name: 'Courses',
      icon: 'cart',
      color: '#2ecb70',
    });
    sectionId = (
      await bed.content.addSection(list.id, bed.ada, {
        name: 'Frais',
        color: '#23c666',
      })
    ).id;
  });

  afterEach(() => bed.destroy());

  const names = async () =>
    (await bed.lists.findOne(list.id, bed.ada)).sections[0].entries.map(
      ({ name }) => name,
    );
  const add = (name: string, userId = bed.ada) =>
    bed.content.addEntry(list.id, sectionId, userId, { name });

  it('adds sections and entries in order, stamped with their author', async () => {
    await bed.content.addSection(list.id, bed.ada, {
      name: 'Épicerie',
      color: '#d85a9a',
    });
    const milk = await add('Lait');
    await add('Œufs');

    expect(milk).toEqual({
      id: expect.any(String) as string,
      name: 'Lait',
      done: false,
      highlighted: false,
      addedBy: 'Ada Test',
      addedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      assignedTo: null,
      reminder: null,
      notes: '',
      commentCount: 0,
    });
    const detail = await bed.lists.findOne(list.id, bed.ada);
    expect(detail.sections.map(({ name }) => name)).toEqual([
      'Frais',
      'Épicerie',
    ]);
    expect(await names()).toEqual(['Lait', 'Œufs']);
  });

  it('renames a section without touching its entries', async () => {
    await add('Lait');

    await bed.content.updateSection(list.id, sectionId, bed.ada, {
      name: 'Produits frais',
    });

    const [section] = (await bed.lists.findOne(list.id, bed.ada)).sections;
    expect(section.name).toBe('Produits frais');
    expect(section.color).toBe('#23c666');
    expect(await names()).toEqual(['Lait']);
  });

  it('recolours a section without touching its name or entries, and both at once', async () => {
    await add('Lait');
    const section = async () =>
      (await bed.lists.findOne(list.id, bed.ada)).sections[0];

    await bed.content.updateSection(list.id, sectionId, bed.ada, {
      color: '#3264ed',
    });

    expect(await section()).toMatchObject({ name: 'Frais', color: '#3264ed' });
    expect(await names()).toEqual(['Lait']);

    await bed.content.updateSection(list.id, sectionId, bed.ada, {
      name: 'Surgelés',
      color: '#d85a9a',
    });
    expect(await section()).toMatchObject({
      name: 'Surgelés',
      color: '#d85a9a',
    });

    // Nothing sent, nothing changed.
    await bed.content.updateSection(list.id, sectionId, bed.ada, {});
    expect(await section()).toMatchObject({
      name: 'Surgelés',
      color: '#d85a9a',
    });
  });

  it('removes a section with its entries and keeps new sections last', async () => {
    await add('Lait');
    const other = await bed.content.addSection(list.id, bed.ada, {
      name: 'Épicerie',
      color: '#d85a9a',
    });

    await bed.content.removeSection(list.id, sectionId, bed.ada);
    await bed.content.addSection(list.id, bed.ada, {
      name: 'Boissons',
      color: '#3264ed',
    });

    const detail = await bed.lists.findOne(list.id, bed.ada);
    expect(detail.sections.map(({ name }) => name)).toEqual([
      'Épicerie',
      'Boissons',
    ]);
    expect(detail.sections[0].id).toBe(other.id);
    expect(detail.sections.flatMap(({ entries }) => entries)).toEqual([]);
  });

  it('renames or removes only sections of the list, for editors', async () => {
    const otherList = await bed.lists.create(bed.ada, {
      name: 'Maison',
      icon: 'home',
      color: '#3264ed',
    });
    await expect(
      bed.content.updateSection(otherList.id, sectionId, bed.ada, {
        name: 'Ailleurs',
      }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      bed.content.removeSection(otherList.id, sectionId, bed.ada),
    ).rejects.toThrow(NotFoundException);

    await bed.lists.addMember(list.id, bed.ada, {
      userId: bed.bob,
      role: 'viewer',
    });
    await expect(
      bed.content.updateSection(list.id, sectionId, bed.bob, { name: 'Pris' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      bed.content.removeSection(list.id, sectionId, bed.bob),
    ).rejects.toThrow(ForbiddenException);

    const [section] = (await bed.lists.findOne(list.id, bed.ada)).sections;
    expect(section).toEqual(
      expect.objectContaining({ id: sectionId, name: 'Frais' }),
    );
  });

  it('updates only the fields sent, and clears nullable ones with null', async () => {
    const milk = await add('Lait');

    await bed.content.updateEntry(list.id, milk.id, bed.ada, {
      notes: 'Demi-écrémé',
      reminder: '2026-10-15T18:00',
    });
    const updated = await bed.content.updateEntry(list.id, milk.id, bed.ada, {
      done: true,
      reminder: null,
    });

    expect(updated).toEqual(
      expect.objectContaining({
        name: 'Lait',
        notes: 'Demi-écrémé',
        done: true,
        reminder: null,
      }),
    );
  });

  it('assigns entries to list members only', async () => {
    const milk = await add('Lait');
    await expect(
      bed.content.updateEntry(list.id, milk.id, bed.ada, {
        assignedTo: bed.bob,
      }),
    ).rejects.toThrow(BadRequestException);

    await bed.lists.addMember(list.id, bed.ada, {
      userId: bed.bob,
      role: 'editor',
    });
    await expect(
      bed.content.updateEntry(list.id, milk.id, bed.ada, {
        assignedTo: bed.bob,
      }),
    ).resolves.toEqual(expect.objectContaining({ assignedTo: bed.bob }));
    await expect(
      bed.content.updateEntry(list.id, milk.id, bed.ada, { assignedTo: null }),
    ).resolves.toEqual(expect.objectContaining({ assignedTo: null }));
  });

  it('reorders a section from the complete list of its entry ids', async () => {
    const [milk, eggs, salad] = [
      await add('Lait'),
      await add('Œufs'),
      await add('Salade'),
    ];

    await bed.content.reorderEntries(list.id, sectionId, bed.ada, {
      entryIds: [salad.id, milk.id, eggs.id],
    });
    expect(await names()).toEqual(['Salade', 'Lait', 'Œufs']);

    for (const entryIds of [
      [salad.id, milk.id],
      [salad.id, milk.id, milk.id],
      [salad.id, milk.id, list.id],
    ]) {
      await expect(
        bed.content.reorderEntries(list.id, sectionId, bed.ada, { entryIds }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('moves an item into another section of the list where it was dropped, closing the gap it left', async () => {
    const [milk, eggs, salad] = [
      await add('Lait'),
      await add('Œufs'),
      await add('Salade'),
    ];
    const pantry = await bed.content.addSection(list.id, bed.ada, {
      name: 'Épicerie',
      color: '#d85a9a',
    });
    const rice = await bed.content.addEntry(list.id, pantry.id, bed.ada, {
      name: 'Riz',
    });
    const publish = vi.spyOn(bed.live, 'publish');

    await bed.content.reorderEntries(list.id, pantry.id, bed.ada, {
      entryIds: [eggs.id, rice.id],
    });

    const sections = (await bed.lists.findOne(list.id, bed.ada)).sections;
    expect(
      sections.map(({ name, entries }) => [
        name,
        entries.map((entry) => entry.name),
      ]),
    ).toEqual([
      ['Frais', ['Lait', 'Salade']],
      ['Épicerie', ['Œufs', 'Riz']],
    ]);
    // No gap is left behind in the section it left.
    expect(
      (
        await bed.dataSource.manager.find(ListEntry, {
          where: { sectionId },
          order: { position: 'ASC' },
        })
      ).map(({ position }) => position),
    ).toEqual([0, 1]);
    // Everything else about it stays: the author and its state.
    expect(sections[1].entries[0]).toMatchObject({
      id: eggs.id,
      addedBy: eggs.addedBy,
      done: false,
    });
    // Everyone with the list open reloads it, once.
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(expect.anything(), {
      type: 'list.changed',
      listId: list.id,
    });

    // And back, into an emptied section too.
    await bed.content.reorderEntries(list.id, sectionId, bed.ada, {
      entryIds: [milk.id, salad.id, eggs.id, rice.id],
    });
    expect(await names()).toEqual(['Lait', 'Salade', 'Œufs', 'Riz']);
    expect(
      (await bed.lists.findOne(list.id, bed.ada)).sections[1].entries,
    ).toEqual([]);
  });

  it('never brings in an item of another list, nor drops one of the section', async () => {
    const milk = await add('Lait');
    const pantry = await bed.content.addSection(list.id, bed.ada, {
      name: 'Épicerie',
      color: '#d85a9a',
    });
    const rice = await bed.content.addEntry(list.id, pantry.id, bed.ada, {
      name: 'Riz',
    });
    const other = await bed.lists.create(bed.ada, {
      name: 'Maison',
      icon: 'home',
      color: '#2ecb70',
    });
    const otherSection = await bed.content.addSection(other.id, bed.ada, {
      name: 'Garage',
      color: '#3264ed',
    });
    const nail = await bed.content.addEntry(
      other.id,
      otherSection.id,
      bed.ada,
      { name: 'Clous' },
    );

    for (const entryIds of [
      [rice.id, nail.id],
      // Bringing milk in without keeping rice.
      [milk.id],
      [rice.id, milk.id, milk.id],
    ]) {
      await expect(
        bed.content.reorderEntries(list.id, pantry.id, bed.ada, { entryIds }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          errorCode: 'lists.entryOrderInvalid',
        }) as unknown,
      });
    }

    expect(await names()).toEqual(['Lait']);
    expect(
      (await bed.lists.findOne(other.id, bed.ada)).sections[0].entries.map(
        ({ name }) => name,
      ),
    ).toEqual(['Clous']);
  });

  it('reorders the sections of a list from the complete list of their ids', async () => {
    const pantry = await bed.content.addSection(list.id, bed.ada, {
      name: 'Épicerie',
      color: '#d85a9a',
    });
    const drinks = await bed.content.addSection(list.id, bed.ada, {
      name: 'Boissons',
      color: '#3264ed',
    });
    const sectionNames = async () =>
      (await bed.lists.findOne(list.id, bed.ada)).sections.map(
        ({ name }) => name,
      );

    await bed.content.reorderSections(list.id, bed.ada, {
      sectionIds: [drinks.id, sectionId, pantry.id],
    });
    expect(await sectionNames()).toEqual(['Boissons', 'Frais', 'Épicerie']);

    for (const sectionIds of [
      [drinks.id, sectionId],
      [drinks.id, sectionId, sectionId],
      [drinks.id, sectionId, list.id],
    ]) {
      await expect(
        bed.content.reorderSections(list.id, bed.ada, { sectionIds }),
      ).rejects.toThrow(BadRequestException);
    }
    expect(await sectionNames()).toEqual(['Boissons', 'Frais', 'Épicerie']);

    await bed.lists.addMember(list.id, bed.ada, {
      userId: bed.bob,
      role: 'viewer',
    });
    await expect(
      bed.content.reorderSections(list.id, bed.bob, {
        sectionIds: [sectionId, pantry.id, drinks.id],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('removes entries, and rejects ids from another list', async () => {
    const milk = await add('Lait');
    const other = await bed.lists.create(bed.ada, {
      name: 'Maison',
      icon: 'home',
      color: '#7868ef',
    });

    await expect(
      bed.content.removeEntry(other.id, milk.id, bed.ada),
    ).rejects.toThrow(NotFoundException);
    await expect(
      bed.content.addEntry(other.id, sectionId, bed.ada, { name: 'X' }),
    ).rejects.toThrow(NotFoundException);

    await bed.content.removeEntry(list.id, milk.id, bed.ada);
    expect(await names()).toEqual([]);
  });

  it('lets editors change content but viewers only read it', async () => {
    await bed.lists.addMember(list.id, bed.ada, {
      userId: bed.bob,
      role: 'viewer',
    });
    await expect(add('Lait', bed.bob)).rejects.toThrow(ForbiddenException);

    await bed.lists.updateMember(list.id, bed.bob, bed.ada, { role: 'editor' });
    await expect(add('Lait', bed.bob)).resolves.toEqual(
      expect.objectContaining({ addedBy: 'Bob Test' }),
    );
    await expect(add('Lait', bed.cyd)).rejects.toThrow(NotFoundException);
  });
});
