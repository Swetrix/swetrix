import {
  Controller,
  UseFilters,
  UseGuards,
  UsePipes,
  ValidationPipe,
  Post,
  Body,
  Ip,
  ConflictException,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  Headers,
  Res,
  BadRequestException,
  Get,
  Param,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBearerAuth,
} from '@nestjs/swagger'
import { I18nValidationExceptionFilter, I18n, I18nContext } from 'nestjs-i18n'
import { isEmail, isUUID } from 'class-validator'
import { randomUUID } from 'crypto'
import { Response } from 'express'

import { checkRateLimit, getIPFromHeaders } from '../common/utils'
import { AuthService } from './auth.service'
import { Public, CurrentUserId, CurrentUser, Auth } from './decorators'
import {
  LoginResponseDto,
  LoginRequestDto,
  OIDCInitiateDto,
  OIDCProcessTokenDto,
  OIDCGetJWTByHashDto,
  RegisterRequestDto,
  RegisterResponseDto,
  RequestChangeEmailDto,
  ConfirmChangeEmailDto,
  RequestResetPasswordDto,
  ConfirmResetPasswordDto,
  ResetPasswordDto,
} from './dtos'
import { JwtAccessTokenGuard, JwtRefreshTokenGuard } from './guards'
import { LetterTemplate } from '../mailer/letter'
import { MailerService } from '../mailer/mailer.service'
import { redis } from '../common/constants'
import { OIDC_ENABLED, OIDC_ONLY_AUTH } from '../common/constants'
import { UserService } from '../user/user.service'

@ApiTags('Auth')
@Controller({ path: 'auth', version: '1' })
@UseFilters(new I18nValidationExceptionFilter())
@UseGuards(JwtAccessTokenGuard)
@UsePipes(
  new ValidationPipe({
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    whitelist: true,
  }),
)
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly mailerService: MailerService,
  ) {}

  @ApiOperation({ summary: 'Get the instance authentication settings' })
  @Public()
  @Get('config')
  getAuthConfig() {
    return { oidcOnlyAuth: OIDC_ONLY_AUTH }
  }

  @ApiOperation({ summary: 'Register a new user' })
  @ApiCreatedResponse({
    description: 'User registered',
    type: RegisterResponseDto,
  })
  @Public()
  @Post('register')
  public async register(
    @Body() body: RegisterRequestDto,
    @I18n() i18n: I18nContext,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ) {
    // If OIDC-only mode is enabled, disable traditional login
    if (OIDC_ONLY_AUTH) {
      throw new ConflictException(i18n.t('auth.oidcOnlyMode'))
    }

    const ip = getIPFromHeaders(headers) || requestIp || ''

    await checkRateLimit(ip, 'register', 5)

    const isRegistrationDisabled =
      await this.authService.isRegistrationDisabled()

    if (isRegistrationDisabled) {
      throw new BadRequestException('Registration is disabled')
    }

    const user = await this.userService.findOne({ email: body.email })

    if (user) {
      throw new ConflictException(i18n.t('user.emailAlreadyUsed'))
    }

    if (body.checkIfLeaked) {
      const isLeaked = await this.authService.checkIfLeaked(body.password)

      if (isLeaked) {
        throw new ConflictException(
          'The provided password is leaked, please use another one',
        )
      }
    }

    if (body.email === body.password) {
      throw new ConflictException(i18n.t('auth.passwordSameAsEmail'))
    }

    const newUser = await this.authService.createUser(body.email, body.password)

    const jwtTokens = await this.authService.generateJwtTokens(newUser.id, true)

    await this.authService.assignUnassignedProjectsToUser(newUser.id)

    return {
      ...jwtTokens,
      user: this.userService.omitSensitiveData(newUser),
    }
  }

  @ApiOperation({ summary: 'Login a user' })
  @ApiOkResponse({
    description: 'User logged in',
    type: LoginResponseDto,
  })
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  public async login(
    @Body() body: LoginRequestDto,
    @I18n() i18n: I18nContext,
    @Headers() headers: Record<string, string>,
    @Ip() reqIP: string,
  ): Promise<LoginResponseDto> {
    // If OIDC-only mode is enabled, disable traditional login
    if (OIDC_ONLY_AUTH) {
      throw new ConflictException(i18n.t('auth.oidcOnlyMode'))
    }

    const ip = getIPFromHeaders(headers) || reqIP || ''

    await checkRateLimit(ip, 'login', 10, 1800)

    const user = await this.authService.getBasicUser(body.email, body.password)

    if (!user) {
      throw new ConflictException(i18n.t('auth.invalidCredentials'))
    }

    if (user.isTwoFactorAuthenticationEnabled) {
      const jwtTokens = await this.authService.generateJwtTokens(user.id, false)

      return {
        ...jwtTokens,
        user: this.userService.omitSensitiveData(user),
      }
    }

    const jwtTokens = await this.authService.generateJwtTokens(user.id, true)

    return {
      ...jwtTokens,
      user: this.userService.omitSensitiveData(user),
    }
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Request a change of email (CE)' })
  @ApiOkResponse({
    description: 'Change email requested',
  })
  @Auth()
  @Post('change-email')
  public async requestChangeEmail(
    @Body() body: RequestChangeEmailDto,
    @CurrentUserId() userId: string,
    @I18n() i18n: I18nContext,
  ): Promise<void> {
    if (OIDC_ONLY_AUTH) {
      throw new ConflictException(i18n.t('auth.oidcOnlyMode'))
    }

    const user = await this.userService.findOne({ id: userId })

    if (!user) {
      throw new UnauthorizedException()
    }

    await checkRateLimit(user.id, 'change-email', 5, 3600)
    const isPasswordValid = await this.authService.comparePassword(
      body.password,
      user.password,
    )

    if (!isPasswordValid) {
      throw new ConflictException(i18n.t('auth.invalidPassword'))
    }

    const newEmail = body.newEmail.toLowerCase()
    if (await this.userService.findOne({ email: newEmail })) {
      throw new ConflictException(i18n.t('user.emailAlreadyUsed'))
    }

    const baseUrl = process.env.BASE_URL || process.env.CLIENT_URL
    if (!baseUrl) {
      throw new BadRequestException(
        'Configure BASE_URL to change your email address',
      )
    }

    const token = randomUUID()
    await redis.set(
      `email_change:v2:${token}`,
      JSON.stringify({ id: user.id, email: user.email, newEmail }),
      'EX',
      3600,
    )

    await this.mailerService.sendEmail(
      newEmail,
      LetterTemplate.MailAddressChangeConfirmation,
      { url: `${baseUrl.replace(/\/$/, '')}/change-email/${token}` },
    )
  }

  @ApiOperation({ summary: 'Request a password reset' })
  @ApiOkResponse({
    description: 'Password reset requested',
  })
  @Public()
  @Post('reset-password')
  public async requestResetPassword(
    @Body() body: RequestResetPasswordDto,
    @I18n() i18n: I18nContext,
    @Headers() headers: Record<string, string>,
    @Ip() requestIp: string,
  ): Promise<void> {
    const ip = getIPFromHeaders(headers) || requestIp || ''

    await checkRateLimit(ip, 'reset-password')
    await checkRateLimit(body.email, 'reset-password')

    const user = await this.userService.findOne({ email: body.email })

    if (!user) {
      throw new ConflictException(i18n.t('auth.accountNotExists'))
    }

    await this.authService.sendResetPasswordEmail(user.id, user.email, headers)
  }

  @ApiOperation({ summary: 'Reset a password' })
  @ApiOkResponse({
    description: 'Password reset',
  })
  @Public()
  @Post('reset-password/confirm/:token')
  @HttpCode(200)
  public async resetPassword(
    @Param() params: ConfirmResetPasswordDto,
    @Body() body: ResetPasswordDto,
    @I18n() i18n: I18nContext,
  ): Promise<void> {
    const userId = await redis.get(`password_reset:${params.token}`)

    if (!userId) {
      throw new ConflictException(i18n.t('auth.invalidResetPasswordToken'))
    }

    await redis.del(`password_reset:${params.token}`)
    await this.authService.resetPassword(userId, body.newPassword)
  }

  @ApiOperation({ summary: 'Confirm a user email change (CE)' })
  @ApiOkResponse({
    description: 'User email confirmed',
  })
  @Public()
  @Get('change-email/confirm/:token')
  public async confirmChangeEmail(
    @Param() params: ConfirmChangeEmailDto,
    @I18n() i18n: I18nContext,
  ): Promise<void> {
    if (OIDC_ONLY_AUTH) {
      throw new ConflictException(i18n.t('auth.oidcOnlyMode'))
    }

    const data = await redis.getdel(`email_change:v2:${params.token}`)
    const invalidToken = new ConflictException(
      i18n.t('auth.invalidChangeEmailToken'),
    )

    if (!data) throw invalidToken

    let payload: { id: string; email: string; newEmail: string }
    try {
      payload = JSON.parse(data)
    } catch {
      throw invalidToken
    }

    if (!isUUID(payload?.id, '4') || !isEmail(payload.newEmail)) {
      throw invalidToken
    }

    const user = await this.userService.findOne({ id: payload.id })
    if (!user || user.email !== payload.email) throw invalidToken

    await this.userService.changeEmail(user, payload.newEmail)
    await this.mailerService.sendEmail(
      user.email,
      LetterTemplate.MailAddressHadChanged,
    )
  }

  @ApiOperation({ summary: 'Refresh a token' })
  @ApiOkResponse({
    description: 'Token refreshed',
  })
  @Public()
  @UseGuards(JwtRefreshTokenGuard)
  @Post('refresh-token')
  @HttpCode(200)
  public async refreshToken(
    @CurrentUserId() userId: string,
    @CurrentUser('refreshToken') refreshToken: string,
    @I18n() i18n: I18nContext,
  ): Promise<{ accessToken: string }> {
    const user = await this.userService.findOne({ id: userId })

    if (!user) {
      throw new UnauthorizedException()
    }

    const isRefreshTokenValid = await this.authService.checkRefreshToken(
      user.id,
      refreshToken,
    )

    if (!isRefreshTokenValid) {
      throw new ConflictException(i18n.t('auth.invalidRefreshToken'))
    }

    const accessToken = await this.authService.generateJwtAccessToken(
      user.id,
      true,
    )

    return { accessToken }
  }

  @ApiOperation({ summary: 'Logout' })
  @ApiOkResponse({
    description: 'Logged out',
  })
  @Public()
  @UseGuards(JwtRefreshTokenGuard)
  @Post('logout')
  @HttpCode(200)
  public async logout(
    @CurrentUserId() userId: string,
    @CurrentUser('refreshToken') refreshToken: string,
    @I18n() i18n: I18nContext,
  ): Promise<void> {
    const user = await this.userService.findOne({ id: userId })

    if (!user) {
      throw new UnauthorizedException()
    }

    const isRefreshTokenValid = await this.authService.checkRefreshToken(
      user.id,
      refreshToken,
    )

    if (!isRefreshTokenValid) {
      throw new ConflictException(i18n.t('auth.invalidRefreshToken'))
    }

    await this.authService.logout(user.id, refreshToken)
  }

  @ApiOperation({ summary: 'Log out from all devices' })
  @ApiOkResponse({
    description: 'Logged out from all devices',
  })
  @UseGuards(JwtRefreshTokenGuard)
  @Post('logout-all')
  @HttpCode(200)
  public async logoutAll(@CurrentUserId() userId: string): Promise<void> {
    const user = await this.userService.findOne({ id: userId })

    if (!user) {
      throw new UnauthorizedException()
    }

    await this.authService.logoutAll(user.id)
  }

  @ApiOperation({ summary: 'Initiate OIDC authentication' })
  @ApiOkResponse({
    description: 'OIDC authentication initiated',
  })
  @Public()
  @Post('oidc/initiate')
  @HttpCode(HttpStatus.OK)
  async initiateOidc(
    @Body() body: OIDCInitiateDto,
    @Headers() headers: Record<string, string>,
    @Ip() reqIP: string,
  ) {
    if (!OIDC_ENABLED) {
      throw new BadRequestException('OIDC authentication is not enabled')
    }

    const ip = getIPFromHeaders(headers) || reqIP || ''
    await checkRateLimit(ip, 'oidc-initiate', 15, 1800)

    return this.authService.generateOidcAuthUrl(body.redirectUrl)
  }

  @ApiOperation({ summary: 'OIDC callback handler' })
  @ApiOkResponse({
    description: 'OIDC authentication completed',
  })
  @Public()
  @Post('oidc/process-token')
  @HttpCode(HttpStatus.CREATED)
  async oidcProcessToken(
    @Body() body: OIDCProcessTokenDto,
    @Headers() headers: Record<string, string>,
    @Ip() reqIP: string,
    @Res() res: Response,
  ) {
    if (!OIDC_ENABLED) {
      return res
        .status(HttpStatus.CONFLICT)
        .json({ error: 'OIDC authentication is not enabled' })
    }

    const ip = getIPFromHeaders(headers) || reqIP || ''
    await checkRateLimit(ip, 'oidc-process-token', 15, 1800)

    const { code, hash, redirectUrl } = body

    try {
      await this.authService.processOidcToken(code, hash, redirectUrl)
      return res.status(HttpStatus.CREATED).end()
    } catch (reason) {
      // If the session already contains user data (duplicate callback), treat as success
      try {
        const isReady = await this.authService.isOidcSessionReady(hash)
        if (isReady) {
          return res.status(HttpStatus.CREATED).end()
        }
      } catch {
        // ignore readiness check errors
      }

      console.error('[ERROR] OIDC Callback Error:', reason)
      return res
        .status(HttpStatus.BAD_REQUEST)
        .json({ error: 'Authentication failed' })
    }
  }

  @ApiOperation({ summary: 'Get JWT access tokens by OIDC initiated hash' })
  @Post('oidc/hash')
  @Public()
  async getJWTByHash(@Body() body: OIDCGetJWTByHashDto): Promise<any> {
    const { hash } = body

    return this.authService.authenticateOidc(hash)
  }
}
