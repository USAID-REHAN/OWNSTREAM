import { Body, Controller, Delete, Get, Headers, HttpCode, Ip, Param, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { CurrentDevice } from './current-device.decorator';
import { DeviceAccessToken, DeviceAccessTokens, DeviceIdentity } from './device-access-tokens.service';
import { DeviceGuard, DeviceRequest } from './device.guard';
import { DevicesService } from './devices.service';
import { CheckPasswordDto } from './dto/check-password.dto';
import { CreatePairingCodeDto } from './dto/create-pairing-code.dto';
import { HostDeviceService, HostDeviceView } from './host-device.service';
import { PairingCodeCreated, PairingService, PairingStatus } from './pairing.service';

/** Routes the host app calls. No Supabase login: before pairing it has none, after pairing it uses its device token. */
@Public()
@Controller('host')
export class HostController {
  constructor(
    private readonly pairing: PairingService,
    private readonly devices: DevicesService,
    private readonly hostDevice: HostDeviceService,
    private readonly accessTokens: DeviceAccessTokens,
  ) {}

  /** First run: the host asks for a six digit code. Limited per IP address. */
  @Post('pairing-code')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createCode(@Body() dto: CreatePairingCodeDto): Promise<PairingCodeCreated> {
    return this.pairing.createCode(dto);
  }

  /** The host polls every 6 seconds; once claimed, the device token is returned exactly once. */
  @Get('pairing-status/:code')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  status(
    @Param('code') code: string,
    @Headers('x-pairing-secret') pairingSecret: string | undefined,
    @Ip() ip: string,
  ): Promise<PairingStatus> {
    return this.pairing.status(code, pairingSecret, ip ?? null);
  }

  /**
   * Swaps the long-lived device token for a JWT that lasts 15 minutes. Only the device token is taken here:
   * a JWT that could buy the next one would never run out.
   */
  @Post('token')
  @UseGuards(DeviceGuard)
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  token(@CurrentDevice() device: DeviceIdentity, @Req() request: DeviceRequest): DeviceAccessToken {
    if (request.deviceAuth !== 'deviceToken') throw new UnauthorizedException('Send the device token to get an access token');
    return this.accessTokens.issue(device);
  }

  /** Lets the host check that its saved token still works (it stops working when unpaired). */
  @Get('device')
  @UseGuards(DeviceGuard)
  device(@CurrentDevice() device: DeviceIdentity): Promise<HostDeviceView> {
    return this.hostDevice.view(device);
  }

  /** The lock screen of the host app. Only for a paired PC, only about its owner, and only a few times a minute. */
  @Post('password-check')
  @UseGuards(DeviceGuard)
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async checkPassword(@CurrentDevice() device: DeviceIdentity, @Body() dto: CheckPasswordDto): Promise<{ correct: boolean }> {
    return { correct: await this.hostDevice.isOwnersPassword(device, dto.password) };
  }

  /** Unpair button in the host app: removes this PC from the account and revokes its token. */
  @Delete('device')
  @UseGuards(DeviceGuard)
  @HttpCode(204)
  async unpair(@CurrentDevice() device: DeviceIdentity, @Ip() ip: string): Promise<void> {
    await this.devices.unpair(device.userId, device.id, ip ?? null);
  }
}
