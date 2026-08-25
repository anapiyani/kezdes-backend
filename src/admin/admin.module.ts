import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { FloorPlanService } from './floorplan.service';
import { MenuAdminService } from './menu-admin.service';
import { BookingsAdminService } from './bookings-admin.service';
import { VenueStaffGuard } from './staff.guard';

@Module({
  controllers: [AdminController],
  providers: [FloorPlanService, MenuAdminService, BookingsAdminService, VenueStaffGuard],
})
export class AdminModule {}
