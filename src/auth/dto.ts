import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  Matches,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';

const PHONE_RE = /^[\d\s()+-]{10,20}$/;

export class RequestCodeDto {
  @ApiProperty({
    example: '+7 701 555 22 33',
    description: 'Любой человеческий формат: +7 701…, 8701…, 701…',
  })
  @IsString()
  @Matches(PHONE_RE, { message: 'Похоже, это не номер телефона' })
  phone: string;
}

export class VerifyCodeDto {
  @ApiProperty({ example: '+7 701 555 22 33' })
  @IsString()
  @Matches(PHONE_RE, { message: 'Похоже, это не номер телефона' })
  phone: string;

  @ApiProperty({ example: '0000', description: 'В деве всегда 0000' })
  @IsString()
  @Length(4, 6, { message: 'Код состоит из 4 цифр' })
  code: string;
}

export class UpdateProfileDto {
  @ApiProperty({ example: 'Нуркелди Анапия' })
  @IsString()
  @MinLength(2, { message: 'Имя слишком короткое' })
  @MaxLength(60)
  name: string;
}

// --- ответы, только для документации ---

export class UserResponse {
  @ApiProperty({ example: 'cmsw36x9f0001xw7apes96tub' })
  id: string;

  @ApiProperty({ example: '+77015552233' })
  phone: string;

  @ApiProperty({ example: 'Нуркелди Анапия', nullable: true })
  name: string | null;

  @ApiProperty({
    example: 'НА',
    nullable: true,
    description: 'Инициалы для аватара на экране профиля',
  })
  initials: string | null;
}

export class RequestCodeResponse {
  @ApiProperty({ example: '+77015552233', description: 'Нормализованный номер' })
  phone: string;

  @ApiProperty({ example: 300, description: 'Сколько секунд живёт код' })
  expiresIn: number;

  @ApiProperty({
    example: '0000',
    required: false,
    description: 'Только при AUTH_DEV_MODE=true. В проде поля не будет.',
  })
  devCode?: string;
}

export class VerifyCodeResponse {
  @ApiProperty()
  accessToken: string;

  @ApiProperty({ type: UserResponse })
  user: UserResponse;

  @ApiProperty({ example: true, description: 'Пользователь только что создан' })
  isNewUser: boolean;

  @ApiProperty({
    example: true,
    description: 'Имени нет — показать экран «Как тебя зовут»',
  })
  needsProfile: boolean;
}
