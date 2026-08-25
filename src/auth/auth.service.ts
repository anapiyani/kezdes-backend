import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

const CODE_TTL_MINUTES = 5;
const MAX_ATTEMPTS = 5;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  private get devMode(): boolean {
    return process.env.AUTH_DEV_MODE !== 'false';
  }

  normalizePhone(raw: string): string {
    let digits = raw.replace(/\D/g, '');
    if (digits.length === 10) digits = `7${digits}`;
    if (digits.startsWith('8') && digits.length === 11) {
      digits = `7${digits.slice(1)}`;
    }
    if (digits.length !== 11 || !digits.startsWith('7')) {
      throw new BadRequestException('Номер должен быть казахстанским, +7…');
    }
    return `+${digits}`;
  }

  async requestCode(rawPhone: string) {
    const phone = this.normalizePhone(rawPhone);
    const code = this.devMode
      ? (process.env.AUTH_DEV_CODE ?? '0000')
      : String(Math.floor(1000 + Math.random() * 9000));

    const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60_000);

    await this.prisma.otpCode.updateMany({
      where: { phone, consumedAt: null },
      data: { consumedAt: new Date() },
    });

    await this.prisma.otpCode.create({ data: { phone, code, expiresAt } });

    if (this.devMode) {
      this.logger.log(`Код для ${phone}: ${code}`);
    } else {
      // TODO: сюда воткнуть SMS-шлюз (Mobizon / SMSC / оператор напрямую).
      this.logger.warn(`SMS-шлюз не подключён, код для ${phone} не отправлен`);
    }

    return {
      phone,
      expiresIn: CODE_TTL_MINUTES * 60,
      devCode: this.devMode ? code : undefined,
    };
  }

  async verifyCode(rawPhone: string, code: string) {
    const phone = this.normalizePhone(rawPhone);

    const otp = await this.prisma.otpCode.findFirst({
      where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });

    if (!otp) {
      throw new UnauthorizedException('Код истёк или не запрашивался');
    }
    if (otp.attempts >= MAX_ATTEMPTS) {
      throw new UnauthorizedException('Слишком много попыток, запроси новый код');
    }
    if (otp.code !== code) {
      await this.prisma.otpCode.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedException('Неверный код');
    }

    await this.prisma.otpCode.update({
      where: { id: otp.id },
      data: { consumedAt: new Date() },
    });

    const existing = await this.prisma.user.findUnique({ where: { phone } });
    const user = existing ?? (await this.prisma.user.create({ data: { phone } }));

    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      phone: user.phone,
    });

    return {
      accessToken,
      user: this.publicUser(user),
      // Имени ещё нет — фронт показывает экран «как тебя зовут».
      isNewUser: !existing,
      needsProfile: !user.name,
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  /** Экран профиля: гость заполняет имя после первого входа. */
  async updateProfile(userId: string, name: string) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { name: name.trim() },
    });
    return this.publicUser(user);
  }

  private publicUser(user: { id: string; phone: string; name: string | null }) {
    return {
      id: user.id,
      phone: user.phone,
      name: user.name,
      /** Инициалы для аватара на экране 13. */
      initials: user.name
        ? user.name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0].toUpperCase())
            .join('')
        : null,
    };
  }
}
