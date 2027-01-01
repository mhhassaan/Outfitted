import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Length, MaxLength, MinLength } from 'class-validator';

export class LoginBody {
  @ApiProperty({ example: 'amina.khan@example.com', maxLength: 254 })
  @IsEmail()
  @MaxLength(254)
  email!: string;
  @ApiProperty({ format: 'password', maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
  @ApiPropertyOptional({ description: 'Local path to return to after sign-in (must start with a single slash).' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  returnTo?: string;
}

export class ChangePasswordBody {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;
  @ApiProperty({
    format: 'password',
    minLength: 10,
    maxLength: 128,
    description: 'At least 10 characters, not on the common-password list, not your email or name, different from the current password.',
  })
  @IsString()
  @MaxLength(256)
  newPassword!: string;
}

export class ForgotPasswordBody {
  @ApiProperty({ maxLength: 254 })
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetPasswordBody {
  @ApiProperty({ description: 'Token from the emailed link.' })
  @IsString()
  @Length(20, 200)
  token!: string;
  @ApiProperty({ format: 'password', minLength: 10, maxLength: 128 })
  @IsString()
  @MaxLength(256)
  newPassword!: string;
}

export class PermissionDto {
  @ApiProperty() code!: string;
  @ApiProperty({ enum: ['OWN', 'TEAM', 'ALL'] }) scope!: 'OWN' | 'TEAM' | 'ALL';
}

export class AuthUserDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiPropertyOptional() employeeCode?: string;
  @ApiPropertyOptional({ nullable: true }) departmentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) managerId?: string | null;
  @ApiPropertyOptional({ nullable: true }) jobTitle?: string | null;
  @ApiPropertyOptional({ nullable: true }) departmentName?: string | null;
  @ApiPropertyOptional({ nullable: true }) floorName?: string | null;
  @ApiPropertyOptional({ nullable: true }) lastLoginAt?: string | null;
}

export class LoginResponse {
  @ApiProperty({ type: AuthUserDto }) user!: AuthUserDto;
  @ApiProperty({ type: [PermissionDto] }) permissions!: PermissionDto[];
  @ApiProperty() mustChangePassword!: boolean;
  @ApiPropertyOptional() returnTo?: string;
}

export class RoleRefDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

export class MenuEntryDto {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty() path!: string;
  @ApiPropertyOptional({ description: 'The entry also depends on live data (for example a pending approval step).' }) dynamic?: boolean;
}

export class MeResponse {
  @ApiProperty({ type: AuthUserDto }) user!: AuthUserDto;
  @ApiProperty({ type: [RoleRefDto] }) roles!: RoleRefDto[];
  @ApiProperty({ type: [PermissionDto] }) permissions!: PermissionDto[];
  @ApiProperty({ type: [MenuEntryDto] }) menu!: MenuEntryDto[];
  @ApiProperty() mustChangePassword!: boolean;
}

export class SessionDto {
  @ApiProperty({ description: 'Session id (refresh token family).' }) id!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty() lastActivityAt!: string;
  @ApiProperty({ nullable: true }) ip!: string | null;
  @ApiProperty({ nullable: true }) userAgent!: string | null;
  @ApiPropertyOptional() current?: boolean;
}

export class MessageResponse {
  @ApiProperty() message!: string;
}
