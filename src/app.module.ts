import { Module } from '@nestjs/common';
import { MysqlModule } from './db/mysql.module';
import { DeclarationNameModule } from './declaration-name/declaration-name.module';

@Module({
  imports: [MysqlModule, DeclarationNameModule],
})
export class AppModule {}
