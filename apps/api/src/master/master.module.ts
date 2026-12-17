import { Module } from '@nestjs/common';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { CategoryTreeService } from './categories/category-tree.service';
import { TagSequenceService } from './categories/tag-sequence.service';
import { CsvExportService } from './csv/csv-export.service';
import { CustomFieldValidatorService } from './custom-fields/custom-field-validator.service';
import { CustomFieldsController } from './custom-fields/custom-fields.controller';
import { CustomFieldsService } from './custom-fields/custom-fields.service';
import { BulkDepartmentController, DepartmentsController } from './departments/departments.controller';
import { DepartmentsService } from './departments/departments.service';
import { ItemModelsController } from './item-models/item-models.controller';
import { ItemModelsService } from './item-models/item-models.service';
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
  controllers: [DepartmentsController, BulkDepartmentController, LocationsController, CategoriesController, CustomFieldsController, ItemModelsController, VendorsController],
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
  ],
  exports: [CsvExportService, CategoryTreeService, TagSequenceService, CustomFieldValidatorService, LocationsService],
})
export class MasterModule {}
