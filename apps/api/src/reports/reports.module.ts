import { Module } from '@nestjs/common';
import { CsvExportService } from '../master/csv/csv-export.service';
import { StockModule } from '../stock/stock.module';
import { AssetReportsProvider } from './asset-reports.provider';
import { FinanceReports } from './finance-reports';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { StockReports } from './stock-reports';

@Module({
  imports: [StockModule],
  controllers: [ReportsController],
  providers: [AssetReportsProvider, StockReports, FinanceReports, ReportsService, CsvExportService],
})
export class ReportsModule {}
