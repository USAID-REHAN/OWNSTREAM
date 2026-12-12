import { Injectable, Logger } from '@nestjs/common';
import type { DeviceEntity } from '../database/entities';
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

  constructor(private readonly supabase: SupabaseService) {}

  async view(device: DeviceEntity): Promise<HostDeviceView> {
    return { ...toDeviceView(device), ownerName: await this.ownerName(device.userId) };
  }

  private async ownerName(userId: string): Promise<string | null> {
    const { data, error } = await this.supabase.admin.from('profiles').select('display_name').eq('id', userId).maybeSingle();
    if (error) this.logger.warn(`Could not read the owner's name: ${error.message}`);
    return (data as { display_name: string } | null)?.display_name ?? null;
  }
}
