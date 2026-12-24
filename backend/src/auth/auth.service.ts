import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AppException } from '../common/exceptions/app.exception';
import { JwtPayload } from '../common/interfaces/authenticated-user.interface';
import { PublicUser, toPublicUser } from '../common/utils/user.mapper';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';

export interface LoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: PublicUser;
}

@Injectable()
export class AuthService {
  /**
   * Compared against when an email is unknown so login latency does not reveal
   * whether an account exists.
   */
  private readonly dummyPasswordHash = bcrypt.hashSync('serviceflow-invalid-login-placeholder', 12);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: LoginDto): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    const passwordMatches = await bcrypt.compare(dto.password, user?.passwordHash ?? this.dummyPasswordHash);

    if (!user || !user.isActive || !passwordMatches) {
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid email or password.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };
    const accessToken = await this.jwt.signAsync(payload);
    const decoded = this.jwt.decode(accessToken) as { iat?: number; exp?: number } | null;
    const expiresIn = decoded?.exp && decoded?.iat ? decoded.exp - decoded.iat : 3600;

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn,
      user: toPublicUser(user),
    };
  }

  async getMe(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw AppException.unauthorized('INVALID_TOKEN', 'Your session is invalid or the account is disabled.');
    }
    return toPublicUser(user);
  }
}
