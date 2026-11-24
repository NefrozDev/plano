import type { Mock } from 'vitest';
import { BlocksController } from './blocks.controller';
import type { BlocksService } from './blocks.service';

describe('BlocksController', () => {
  let blocks: Record<'list' | 'block' | 'unblock', Mock>;
  let controller: BlocksController;

  beforeEach(() => {
    blocks = {
      list: vi.fn().mockResolvedValue('list'),
      block: vi.fn().mockResolvedValue('block'),
      unblock: vi.fn().mockResolvedValue(undefined),
    };
    controller = new BlocksController(blocks as unknown as BlocksService);
  });

  it('delegates every route for the signed-in user', async () => {
    await expect(controller.findAll('user-1')).resolves.toBe('list');
    await expect(controller.block('user-1', 'user-2')).resolves.toBe('block');
    await expect(controller.unblock('user-1', 'user-2')).resolves.toBe(
      undefined,
    );

    expect(blocks.list).toHaveBeenCalledExactlyOnceWith('user-1');
    expect(blocks.block).toHaveBeenCalledExactlyOnceWith('user-1', 'user-2');
    expect(blocks.unblock).toHaveBeenCalledExactlyOnceWith('user-1', 'user-2');
  });
});
