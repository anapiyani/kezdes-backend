import { Module } from '@nestjs/common';
import { FloorPlanConstructorModule } from '../floorplan/floorplan.module';
import { VenuesService } from './venues.service';
import { VenuesController } from './venues.controller';

@Module({
  imports: [FloorPlanConstructorModule],
  controllers: [VenuesController],
  providers: [VenuesService],
})
export class VenuesModule {}
