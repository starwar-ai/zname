import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  await app.listen(config.port);
  console.log(`declaration-name-service listening on ${config.port}`);
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
