import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { DeclarationNameService } from './declaration-name.service';
import {
  ApproveRequest,
  GenerateRequest,
  RejectRequest,
  ResolveRequest,
  WritebackRequest,
} from './dto';

@Controller('/api/declaration-names')
export class DeclarationNameController {
  constructor(private readonly service: DeclarationNameService) {}

  @Post('/resolve')
  resolve(@Body() body: ResolveRequest) {
    return this.service.resolve(body);
  }

  @Post('/generate')
  generate(@Body() body: GenerateRequest) {
    return this.service.createGenerationJob(body.items);
  }

  @Get('/jobs/:id')
  getJob(@Param('id') id: string) {
    return this.service.getJob(Number(id));
  }

  @Get('/reviews')
  getReviews(
    @Query('limit') limit = '50',
    @Query('offset') offset = '0',
    @Query('keyword') keyword?: string,
  ) {
    return this.service.getReviews({
      limit: Number(limit),
      offset: Number(offset),
      keyword,
    });
  }

  @Post('/mappings/:id/approve')
  approve(@Param('id') id: string, @Body() body: ApproveRequest) {
    return this.service.approve(Number(id), body);
  }

  @Post('/mappings/:id/reject')
  reject(@Param('id') id: string, @Body() body: RejectRequest) {
    return this.service.reject(Number(id), body);
  }

  @Post('/writeback')
  writeback(@Body() body: WritebackRequest) {
    return this.service.writeback(body);
  }
}
