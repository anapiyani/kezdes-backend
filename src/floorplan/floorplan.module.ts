import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { FloorPlanController, TableBlocksController } from './floorplan.controller';
import { HoldsController } from './holds.controller';
import { FloorPlanService } from './floorplan.service';
import { CombinationsService } from './combinations.service';
import { AvailabilityService } from './availability.service';
import { HoldsService } from './holds.service';
import { AuditService } from './audit.service';

/**
 * Конструктор плана зала: редактор, публикация, версии, сборки, блокировки
 * и удержания.
 *
 * AvailabilityService экспортируется: правило «занят ли стол» должно быть
 * записано один раз, и брони обязаны спрашивать здесь же.
 */
@Module({
  imports: [PrismaModule],
  controllers: [FloorPlanController, TableBlocksController, HoldsController],
  providers: [
    FloorPlanService,
    CombinationsService,
    AvailabilityService,
    HoldsService,
    AuditService,
  ],
  exports: [AvailabilityService, HoldsService],
})
export class FloorPlanConstructorModule {}
