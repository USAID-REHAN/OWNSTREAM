import { Global, Module } from '@nestjs/common';
import { ClusterBus } from './cluster-bus.service';
import { RedisService } from './redis.service';
import { RevocationList } from './revocation-list.service';

/** Redis, the messages between the copies of the server, and the revocation list with its Bloom filter. */
@Global()
@Module({
  providers: [RedisService, ClusterBus, RevocationList],
  exports: [RedisService, ClusterBus, RevocationList],
})
export class ClusterModule {}
