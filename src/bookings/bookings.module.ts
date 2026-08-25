import { Module } from '@nestjs/common';
import { FloorPlanConstructorModule } from '../floorplan/floorplan.module';
import { BookingsService } from './bookings.service';
import { BookingsController } from './bookings.controller';

@Module({
  imports: [FloorPlanConstructorModule],
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
