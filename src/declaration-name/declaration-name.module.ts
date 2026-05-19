import { Module } from '@nestjs/common';
import { DeclarationNameController } from './declaration-name.controller';
import { DeclarationNameService } from './declaration-name.service';
import { OpenAiDeclarationGenerator } from '../openai/openai-declaration-generator';

@Module({
  controllers: [DeclarationNameController],
  providers: [DeclarationNameService, OpenAiDeclarationGenerator],
})
export class DeclarationNameModule {}
