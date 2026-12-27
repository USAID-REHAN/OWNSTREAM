import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DeviceEntity } from '../database/entities';
import type { DeviceIdentity } from './device-access-tokens.service';
import { SupabaseService } from '../supabase/supabase.service';
import { DeviceView, toDeviceView } from './devices.service';

export interface HostDeviceView extends DeviceView {
  /** Shown in the host app as "Paired with". Null when the profile could not be read. */
  ownerName: string | null;
}

/** What the host app shows about itself. */
@Injectable()
export class HostDeviceService {
  private readonly logger = new Logger('HostDevice');

  constructor(
    private readonly supabase: SupabaseService,
    @InjectRepository(DeviceEntity) private readonly devices: Repository<DeviceEntity>,
  ) {}

  async view(pc: DeviceIdentity): Promise<HostDeviceView> {
    // Read again, also with a JWT: the host app asks this to learn whether it is still paired.
    const device = await this.devices.findOneBy({ id: pc.id, userId: pc.userId, role: 'host' });
    if (!device) throw new UnauthorizedException('Unknown or unpaired device');
    return { ...toDeviceView(device), ownerName: await this.ownerName(device.userId) };
  }

  /** The lock screen of the host app: is this the password of the account the PC is paired with? */
  async isOwnersPassword(pc: DeviceIdentity, password: string): Promise<boolean> {
    try {
      const { data, error } = await this.supabase.admin.auth.admin.getUserById(pc.userId);
      if (error) throw error;
      if (!data.user?.email) throw new Error('The account has no email address');
      return await this.supabase.isPassword(data.user.email, password);
    } catch (err) {
      this.logger.warn(`Could not check a password: ${(err as Error).message}`);
      throw new ServiceUnavailableException('The password could not be checked right now');
    }
  }

  private async ownerName(userId: string): Promise<string | null> {
    const { data, error } = await this.supabase.admin.from('profiles').select('display_name').eq('id', userId).maybeSingle();
    if (error) this.logger.warn(`Could not read the owner's name: ${error.message}`);
    return (data as { display_name: string } | null)?.display_name ?? null;
  }
}
