import { Module } from '@nestjs/common';
import { AssetAuditsController } from './asset-audits.controller';
import { AssetAuditsService } from './asset-audits.service';
import { AssetCsvImporter } from './asset-csv-importer';
import { AssetLifecycle } from './asset-lifecycle.service';
import { AssetsController, AssignmentsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { AssignmentsService } from './assignments.service';
import { PrismaCustomFieldsValidator, PrismaTagAllocator } from './default-ports';
import { AssetAttachmentOwner } from './asset-attachment-owner';
import { MasterModule } from '../master/master.module';
import { CsvExportService } from '../master/csv/csv-export.service';
import { LabelsService } from './labels.service';
import { CUSTOM_FIELDS_VALIDATOR, TAG_ALLOCATOR } from './ports';

/**
 * Asset register and assignments (Phase 2). The two ports bind to the Prisma defaults; the master-data module
 * replaces them by providing the same tokens (see ports.ts).
 */
@Module({
  imports: [MasterModule],
  controllers: [AssetsController, AssignmentsController, AssetAuditsController],
  providers: [
    AssetLifecycle,
    AssetsService,
    AssignmentsService,
    AssetAuditsService,
    LabelsService,
    CsvExportService,
    AssetAttachmentOwner,
    AssetCsvImporter,
    { provide: TAG_ALLOCATOR, useClass: PrismaTagAllocator },
    { provide: CUSTOM_FIELDS_VALIDATOR, useClass: PrismaCustomFieldsValidator },
  ],
  exports: [AssetsService, AssignmentsService, AssetAuditsService, LabelsService, AssetLifecycle, AssetCsvImporter, TAG_ALLOCATOR, CUSTOM_FIELDS_VALIDATOR],
})
export class AssetsModule {}
