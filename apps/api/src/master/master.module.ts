import { Module } from '@nestjs/common';
import { AttachmentOwnerRegistry } from './attachments/attachment-owner.registry';
import { AttachmentScanner, ClamavScanner } from './attachments/attachment-scanner';
import { AttachmentStorage } from './attachments/attachment-storage.service';
import { AttachmentsController } from './attachments/attachments.controller';
import { AttachmentsService } from './attachments/attachments.service';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { CategoryTreeService } from './categories/category-tree.service';
import { TagSequenceService } from './categories/tag-sequence.service';
import { CsvExportService } from './csv/csv-export.service';
import { CustomFieldValidatorService } from './custom-fields/custom-field-validator.service';
import { CustomFieldsController } from './custom-fields/custom-fields.controller';
import { CustomFieldsService } from './custom-fields/custom-fields.service';
import { DepartmentsController } from './departments/departments.controller';
import { DepartmentsService } from './departments/departments.service';
import { ImportRegistry } from './imports/import.types';
import { ImportersBootstrap } from './imports/importers.bootstrap';
import { LocationsImporter } from './imports/importers/locations.importer';
import { OpeningStockImporter } from './imports/importers/opening-stock.importer';
import { UsersImporter } from './imports/importers/users.importer';
import { VendorsImporter } from './imports/importers/vendors.importer';
import { ImportsController } from './imports/imports.controller';
import { ImportsService } from './imports/imports.service';
import { ItemModelsController } from './item-models/item-models.controller';
import { ItemModelsService } from './item-models/item-models.service';
import { KitsController } from './kits/kits.controller';
import { KitsService } from './kits/kits.service';
import { LocationsController } from './locations/locations.controller';
import { LocationsService } from './locations/locations.service';
import { VendorsController } from './vendors/vendors.controller';
import { VendorsService } from './vendors/vendors.service';

/**
 * Phase 2 master data, configuration and imports (SRS 3.2, 3.3).
 *
 * Exported for other modules: TagSequenceService (asset tag allocation), CustomFieldValidatorService
 * (customFields JSON of assets, models, licenses), CategoryTreeService, CsvExportService (POST list exports).
 */
@Module({
  controllers: [
    DepartmentsController,
    LocationsController,
    CategoriesController,
    CustomFieldsController,
    ItemModelsController,
    VendorsController,
    KitsController,
    AttachmentsController,
    ImportsController,
  ],
  providers: [
    CsvExportService,
    CategoryTreeService,
    TagSequenceService,
    CustomFieldValidatorService,
    DepartmentsService,
    LocationsService,
    CategoriesService,
    CustomFieldsService,
    ItemModelsService,
    VendorsService,
    KitsService,
    ImportRegistry,
    ImportsService,
    UsersImporter,
    VendorsImporter,
    LocationsImporter,
    OpeningStockImporter,
    ImportersBootstrap,
    AttachmentOwnerRegistry,
    AttachmentStorage,
    AttachmentsService,
    { provide: AttachmentScanner, useClass: ClamavScanner },
  ],
  exports: [
    AttachmentsService,
    ImportRegistry,
    AttachmentOwnerRegistry,
    AttachmentStorage,
    AttachmentScanner,
    CsvExportService,
    CategoryTreeService,
    TagSequenceService,
    CustomFieldValidatorService,
    LocationsService,
  ],
})
export class MasterModule {}
