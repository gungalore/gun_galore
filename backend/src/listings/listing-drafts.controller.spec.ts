// `meilisearch` ships ESM that ts-jest won't transform; importing the module
// metadata (ListingsModule -> ListingsService -> SearchService) only needs the
// symbol to exist.
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import 'reflect-metadata';
import { GUARDS_METADATA, HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { ListingDraftsController } from './listing-drafts.controller';
import { ListingDraftsService } from './listing-drafts.service';
import { ListingDraftsCleanupService } from './listing-drafts.scheduler';
import { ListingsModule } from './listings.module';
import { ListingsController } from './listings.controller';
import { AuthGuard } from '../auth/auth.guard';

function makeFile(): Express.Multer.File {
  const buffer = Buffer.from('jpeg');
  return {
    fieldname: 'file',
    originalname: 'photo.jpg',
    encoding: '7bit',
    mimetype: 'image/jpeg',
    buffer,
    size: buffer.length,
  } as Express.Multer.File;
}

describe('ListingDraftsController', () => {
  let drafts: {
    getMine: jest.Mock;
    save: jest.Mock;
    discard: jest.Mock;
    uploadImage: jest.Mock;
    deleteImage: jest.Mock;
    reorder: jest.Mock;
  };
  let controller: ListingDraftsController;

  beforeEach(() => {
    drafts = {
      getMine: jest.fn().mockResolvedValue({ draft: null }),
      save: jest.fn().mockResolvedValue({ draft: { id: 'd1' } }),
      discard: jest.fn().mockResolvedValue({ discarded: true }),
      uploadImage: jest.fn().mockResolvedValue({ id: 'm1' }),
      deleteImage: jest.fn().mockResolvedValue(undefined),
      reorder: jest.fn().mockResolvedValue([]),
    };
    controller = new ListingDraftsController(drafts as never);
  });

  it('GET /listings/drafts/me delegates the authenticated user id', async () => {
    await expect(controller.getMine('user-1')).resolves.toEqual({
      draft: null,
    });
    expect(drafts.getMine).toHaveBeenCalledWith('user-1');
  });

  it('PUT /listings/drafts/me delegates the DTO', async () => {
    const dto = {
      payload: { title: 'x' },
      step: 2,
      schemaVersion: 1,
      expectedRevision: 3,
    };
    await expect(controller.save('user-1', dto)).resolves.toEqual({
      draft: { id: 'd1' },
    });
    expect(drafts.save).toHaveBeenCalledWith('user-1', dto);
  });

  it('DELETE /listings/drafts/me delegates and returns the service shape', async () => {
    await expect(controller.discard('user-1')).resolves.toEqual({
      discarded: true,
    });
    expect(drafts.discard).toHaveBeenCalledWith('user-1');
  });

  it('POST /listings/drafts/me/images prefers query kind, then form kind, then lets the service default', async () => {
    const file = makeFile();
    await controller.uploadImage('user-1', file, 'SERIAL_PROOF', 'LICENCE_PROOF');
    expect(drafts.uploadImage).toHaveBeenLastCalledWith(
      'user-1',
      file,
      'SERIAL_PROOF',
    );

    await controller.uploadImage('user-1', file, undefined, 'LICENCE_PROOF');
    expect(drafts.uploadImage).toHaveBeenLastCalledWith(
      'user-1',
      file,
      'LICENCE_PROOF',
    );

    await controller.uploadImage('user-1', file, undefined, undefined);
    expect(drafts.uploadImage).toHaveBeenLastCalledWith(
      'user-1',
      file,
      undefined,
    );
  });

  it('PUT /listings/drafts/me/images/order delegates kind + ids', async () => {
    const dto = { kind: 'LISTING_IMAGE' as const, ids: ['m2', 'm1'] };
    await expect(controller.reorder('user-1', dto)).resolves.toEqual([]);
    expect(drafts.reorder).toHaveBeenCalledWith('user-1', dto);
  });

  it('DELETE /listings/drafts/me/images/:mediaId delegates user + media id', async () => {
    await expect(
      controller.removeImage('user-1', 'media-1'),
    ).resolves.toBeUndefined();
    expect(drafts.deleteImage).toHaveBeenCalledWith('user-1', 'media-1');
  });
});

describe('ListingDraftsController wiring', () => {
  it('is auth-guarded at the controller level', () => {
    const guards =
      (Reflect.getMetadata(
        GUARDS_METADATA,
        ListingDraftsController,
      ) as unknown[]) ?? [];
    expect(guards).toContain(AuthGuard);
  });

  it('DELETE /me/images/:mediaId is 204', () => {
    const status = Reflect.getMetadata(
      HTTP_CODE_METADATA,
      ListingDraftsController.prototype.removeImage,
    );
    expect(status).toBe(204);
  });
});

describe('ListingsModule draft wiring', () => {
  it('registers ListingDraftsController before ListingsController (literal drafts routes beat :id)', () => {
    const controllers =
      (Reflect.getMetadata('controllers', ListingsModule) as unknown[]) ?? [];
    const draftsIndex = controllers.indexOf(ListingDraftsController);
    const listingsIndex = controllers.indexOf(ListingsController);
    expect(draftsIndex).toBeGreaterThanOrEqual(0);
    expect(listingsIndex).toBeGreaterThanOrEqual(0);
    expect(draftsIndex).toBeLessThan(listingsIndex);
  });

  it('provides the drafts service + cleanup scheduler and exports the service for the account-deletion hook', () => {
    const providers =
      (Reflect.getMetadata('providers', ListingsModule) as unknown[]) ?? [];
    const exports =
      (Reflect.getMetadata('exports', ListingsModule) as unknown[]) ?? [];
    expect(providers).toContain(ListingDraftsService);
    expect(providers).toContain(ListingDraftsCleanupService);
    expect(exports).toContain(ListingDraftsService);
  });
});
