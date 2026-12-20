import { Global, Module } from '@nestjs/common';
import { AuthCache } from './auth-cache.service';
import { SupabaseAuthGuard } from './supabase-auth.guard';
import { SupabaseJwtVerifier } from './supabase-jwt.service';

@Global()
@Module({
  providers: [AuthCache, SupabaseAuthGuard, SupabaseJwtVerifier],
  exports: [AuthCache, SupabaseAuthGuard, SupabaseJwtVerifier],
})
export class AuthModule {}
