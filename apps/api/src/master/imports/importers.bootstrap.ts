import { Injectable, OnModuleInit } from '@nestjs/common';
import { ImportRegistry } from './import.types';
import { LocationsImporter } from './importers/locations.importer';
import { OpeningStockImporter } from './importers/opening-stock.importer';
import { UsersImporter } from './importers/users.importer';
import { VendorsImporter } from './importers/vendors.importer';

/** Registers the importers of this module. The assets module registers entity `assets`, the licenses module `licenses`, the same way. */
@Injectable()
export class ImportersBootstrap implements OnModuleInit {
  constructor(
    private readonly registry: ImportRegistry,
    users: UsersImporter,
    vendors: VendorsImporter,
    locations: LocationsImporter,
    stock: OpeningStockImporter,
  ) {
    this.all = [users, vendors, locations, stock];
  }

  private readonly all;

  onModuleInit(): void {
    for (const i of this.all) this.registry.register(i);
  }
}
