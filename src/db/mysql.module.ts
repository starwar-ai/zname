import { Global, Module } from '@nestjs/common';
import mysql from 'mysql2/promise';
import { config } from '../config';

export const MYSQL_POOL = Symbol('MYSQL_POOL');

@Global()
@Module({
  providers: [
    {
      provide: MYSQL_POOL,
      useFactory: () =>
        mysql.createPool({
          ...config.mysql,
          waitForConnections: true,
          connectionLimit: 10,
          namedPlaceholders: true,
          charset: 'utf8mb4',
        }),
    },
  ],
  exports: [MYSQL_POOL],
})
export class MysqlModule {}
