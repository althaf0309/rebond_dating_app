import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AdminAuth, AdminGuard } from './admin/admin-auth';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { InsightsService } from './admin/insights.service';
import { StaffService } from './admin/staff.service';
import { PricesService } from './payments/prices.service';
import { AccessService, AuthGuard, Public } from './auth/access.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { DevOtpSender, OtpSender } from './auth/otp-sender';
import { ErrorFilter, PrismaService, RateLimiter } from './common';
import { config } from './config';
import { DiscoveryService } from './discovery/discovery.service';
import { LikesController } from './likes/likes.controller';
import { LikesService } from './likes/likes.service';
import { MediaController, MediaStore } from './profiles/media';
import { ProfilesController } from './profiles/profiles.controller';
import { ProfilesService } from './profiles/profiles.service';
import { VerificationService } from './profiles/verification.service';
import { RealtimeGateway } from './realtime.gateway';
import { RoomsController } from './rooms/rooms.controller';
import { RoomsService } from './rooms/rooms.service';
import { GroupsService } from './rooms/groups.service';
import { DuosController } from './duos/duos.controller';
import { DuosService } from './duos/duos.service';
import { CallsController } from './calls/calls.controller';
import { CallsService } from './calls/calls.service';
import { TalkController } from './talk/talk.controller';
import { AvatarService } from './talk/avatar.service';
import { TalkService } from './talk/talk.service';
import { KycController } from './kyc/kyc.controller';
import { KycService } from './kyc/kyc.service';
import { PanVerifier } from './kyc/cashfree';
import { PaymentsController, PaymentsPublicController } from './payments/payments.controller';
import { PayoutsService } from './payouts/payouts.service';
import { PaymentsService } from './payments/payments.service';
import { SafetyController } from './safety/safety.controller';
import { SafetyService } from './safety/safety.service';

@Controller('health')
class HealthController {
  constructor(private readonly db: PrismaService) {}
  @Public() @Get() async check() { await this.db.$queryRaw`SELECT 1`; return { ok: true }; }
}

@Module({
  imports: [JwtModule.register({ secret: config.JWT_SECRET })],
  controllers: [HealthController, AuthController, ProfilesController, MediaController, LikesController, RoomsController, SafetyController, AdminController, DuosController, CallsController, PaymentsController, PaymentsPublicController, TalkController, KycController],
  providers: [
    PrismaService, RateLimiter, RealtimeGateway, AccessService, AuthService, { provide: OtpSender, useClass: DevOtpSender },
    MediaStore, ProfilesService, DiscoveryService, LikesService, RoomsService, SafetyService, VerificationService,
    AdminAuth, AdminGuard, AdminService, InsightsService, StaffService, PricesService, GroupsService, DuosService, CallsService, PaymentsService, PayoutsService, TalkService, AvatarService, KycService, PanVerifier,
    { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}
