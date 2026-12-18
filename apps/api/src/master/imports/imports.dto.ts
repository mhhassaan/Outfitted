import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { ListQueryBase } from '../master.util';

export class ImportBody {
  @ApiPropertyOptional({ enum: ['true', 'false'], default: 'true', description: 'Multipart text field. true (default): dry run, nothing is written.' })
  @IsOptional()
  @IsIn(['true', 'false'])
  dryRun?: string;
}

export class ListImportsQuery extends ListQueryBase {}

export class ImportErrorView {
  @ApiProperty({ description: 'Row number in the file; the header is row 1.' }) row!: number;
  @ApiProperty({ nullable: true }) column!: string | null;
  @ApiProperty({ nullable: true }) value!: string | null;
  @ApiProperty() message!: string;
  @ApiProperty() code!: string;
}

export class ImportBatchView {
  @ApiProperty() id!: string;
  @ApiProperty() entity!: string;
  @ApiProperty() dryRun!: boolean;
  @ApiProperty() status!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty({ description: 'SHA-256 of the file; a real run must repeat the same file.' }) fileHash!: string;
  @ApiProperty() totalRows!: number;
  @ApiProperty({ description: 'Dry run: rows that would be created. Real run: rows created.' }) toCreate!: number;
  @ApiProperty() toUpdate!: number;
  @ApiProperty({ description: 'Rows with at least one error.' }) rejected!: number;
  @ApiPropertyOptional({ description: 'Real run only.' }) created?: number;
  @ApiPropertyOptional({ description: 'Real run only.' }) updated?: number;
  @ApiProperty({ type: [ImportErrorView], description: 'The first 200 errors; the full list is GET /imports/{id}/errors.csv.' }) errors!: ImportErrorView[];
  @ApiProperty() errorCount!: number;
  @ApiProperty({ description: 'A users import whose credentials CSV has not been downloaded yet.' }) credentialsAvailable!: boolean;
  @ApiProperty({ nullable: true }) sourceBatchId!: string | null;
  @ApiProperty() uploadedById!: string;
  @ApiProperty({ nullable: true }) appliedAt!: string | null;
  @ApiProperty() createdAt!: string;
}

export class ImportBatchPage {
  @ApiProperty({ type: [ImportBatchView] }) items!: ImportBatchView[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}
