import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { VenuesModule } from './venues/venues.module';
import { BookingsModule } from './bookings/bookings.module';
import { MapsModule } from './maps/maps.module';
import { NotificationsModule } from './notifications/notifications.module';
import { MeModule } from './me/me.module';
import { SearchModule } from './search/search.module';
import { SupportModule } from './support/support.module';
import { MenuModule } from './menu/menu.module';
import { FloorPlanConstructorModule } from './floorplan/floorplan.module';
import { AdminModule } from './admin/admin.module';
import { ReviewsModule } from './reviews/reviews.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    VenuesModule,
    BookingsModule,
    MapsModule,
    NotificationsModule,
    MeModule,
    SearchModule,
    SupportModule,
    MenuModule,
    AdminModule,
    FloorPlanConstructorModule,
    ReviewsModule,
  ],
})
export class AppModule {}
