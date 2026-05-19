import { Module } from '@nestjs/common';
import { MysqlModule } from './db/mysql.module';
import { DeclarationNameModule } from './declaration-name/declaration-name.module';
import { HealthController } from './health.controller';

@Module({
  imports: [MysqlModule, DeclarationNameModule],
  controllers: [HealthController],
})
export class AppModule {}
