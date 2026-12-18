import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LocationType } from '@prisma/client';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ListQueryBase } from '../master.util';

export const LOCATION_TYPES = Object.values(LocationType);

export class CreateLocationBody {
  @ApiProperty({ minLength: 2, maxLength: 100, description: 'Must not contain "/".' }) @IsString() @Length(2, 100) name!: string;
  @ApiProperty({ enum: LOCATION_TYPES }) @IsIn(LOCATION_TYPES) type!: LocationType;
  @ApiPropertyOptional({ nullable: true, description: 'Absent only for a SITE.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) code?: string;
  @ApiPropertyOptional({ description: 'Defaults to the parent site (a SITE uses its own name).' }) @IsOptional() @IsString() @Length(1, 60) site?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(-5) @Max(200) floorNumber?: number;
}

export class UpdateLocationBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) name?: string;
  @ApiPropertyOptional({ enum: LOCATION_TYPES }) @IsOptional() @IsIn(LOCATION_TYPES) type?: LocationType;
  @ApiPropertyOptional({ nullable: true, description: 'Moves the location (and its subtree). A loop is 409.' }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(30) code?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 60) site?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(-5) @Max(200) floorNumber?: number | null;
}

export class ListLocationsQuery extends ListQueryBase {
  @ApiPropertyOptional({ description: 'true: the whole active tree as nested nodes instead of a page.' }) @IsOptional() @IsIn(['true', 'false']) tree?: string;
}

export class VacantDesksQuery extends ListQueryBase {}

export class LocationResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ nullable: true }) parentId!: string | null;
  @ApiProperty({ enum: LOCATION_TYPES }) type!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) code!: string | null;
  @ApiProperty() site!: string;
  @ApiProperty({ nullable: true }) floorNumber!: number | null;
  @ApiProperty({ example: '/HQ/Main Building/Floor 2' }) path!: string;
  @ApiProperty({ nullable: true }) archivedAt!: string | null;
}

export class StockLocationRef {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() kind!: string;
}

export class LocationDetailResponse extends LocationResponse {
  @ApiProperty() childCount!: number;
  @ApiProperty({ type: [StockLocationRef], description: 'Stock locations linked to this location.' }) stockLocations!: StockLocationRef[];
}

export class LocationNode extends LocationResponse {
  @ApiProperty({ type: () => [LocationNode] }) children!: LocationNode[];
}

export class LocationPage {
  @ApiProperty({ type: [LocationResponse] }) items!: LocationResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
}
