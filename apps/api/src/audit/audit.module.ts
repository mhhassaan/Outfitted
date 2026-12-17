import { Global, Module } from '@nestjs/common';
import { AuditController, CustodyController } from './audit.controller';
import { AuditViewsService } from './audit-views.service';
import { AuditQueryService } from './audit-query.service';
import { AuditVerifier } from './audit-verifier';
import { AuditService } from './audit.service';

@Global()
@Module({
  controllers: [AuditController, CustodyController],
  providers: [AuditService, AuditVerifier, AuditQueryService, AuditViewsService],
  exports: [AuditService, AuditVerifier],
})
export class AuditModule {}
