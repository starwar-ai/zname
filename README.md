# 报关名称标准化服务

这是一个 ERP 可调用的报关中英文品名标准化服务骨架，按 `name + name_eng` 去重生成映射，支持模型生成、人工审核、审计日志和显式回写。

## 启动

```bash
npm install
copy .env.example .env
npm run build
npm run start
```

## 多模型配置

服务支持按顺序配置多个大模型供应商，前一个失败会自动尝试下一个：

```bash
LLM_PROVIDER_ORDER=openai,kimi,minimax

OPENAI_API_KEY=...
OPENAI_MODEL=gpt-4.1

KIMI_API_KEY=...
KIMI_MODEL=kimi-k2-0711-preview
KIMI_BASE_URL=https://api.moonshot.cn/v1
KIMI_TEMPERATURE=1

MINIMAX_API_KEY=...
MINIMAX_MODEL=MiniMax-M2.7
MINIMAX_BASE_URL=https://api.minimax.io/anthropic
MINIMAX_TEMPERATURE=0.1
```

`openai` 使用 Responses API + JSON Schema；`kimi` 使用 OpenAI-compatible Chat Completions + `json_schema`；`minimax` 使用 MiniMax 推荐的 Anthropic-compatible Messages API，并由服务端解析和校验 JSON 输出。

先在 `.env` 配好 MySQL 连接，然后执行：

```bash
npm run migrate
```

再导入现有模板：

```bash
npm run import:template -- dms_declaration_mapping_template.csv
```

## 主要接口

- `POST /api/declaration-names/resolve`：查询或创建映射，缺失项默认创建生成任务。
- `POST /api/declaration-names/generate`：批量提交生成任务。
- `GET /api/declaration-names/jobs/:id`：查看任务进度。
- `GET /api/declaration-names/reviews`：查看待复核映射。
- `POST /api/declaration-names/mappings/:id/approve`：审核通过。
- `POST /api/declaration-names/mappings/:id/reject`：驳回。
- `POST /api/declaration-names/writeback`：只回写已审核通过的映射。

## 批量初始化

服务内置实时任务，也提供 OpenAI Batch JSONL 生成：

```bash
npm run batch:jsonl -- dms_declaration_mapping_template.csv declaration_name_batch.jsonl
```

默认生成 OpenAI Responses 格式。也可以指定：

```bash
$env:BATCH_PROVIDER="kimi"; npm run batch:jsonl -- dms_declaration_mapping_template.csv kimi_batch.jsonl
$env:BATCH_PROVIDER="minimax"; npm run batch:jsonl -- dms_declaration_mapping_template.csv minimax_batch.jsonl
```

生成的 JSONL 可上传到对应兼容接口的批处理能力执行，结果再按 `custom_id` 回灌到 `declaration_name_mapping`。MiniMax 文件使用 Anthropic-compatible `/v1/messages` 请求体，base URL 应配置为 `https://api.minimax.io/anthropic`。

## 生产接入建议

- ERP 前端只调用本服务，不暴露 `OPENAI_API_KEY`。
- `confidence >= 0.90` 且未命中风险规则才自动通过。
- 电池、充电器、刀片、液体、喷雾、配件等敏感或易错品类强制复核。
- 回写必须走显式接口，并记录审计日志。
