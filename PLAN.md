# 报关名称标准化服务方案

## 评审结论

- 现有方向正确：应按 `name + name_eng` 去重生成映射，缓存复用，再回写明细，不能每一行实时调模型。
- 当前 [报关名称服务.md](C:\Projects\z\zname\报关名称服务.md:1) 仍偏离线脚本方案，缺少 ERP 前端可直接调用的 API、审核状态、幂等、权限、任务状态和回写边界。
- 当前 CSV 实际是去重后的 2,308 组模板，`row_count` 合计覆盖 8,580 行历史明细；其中 1,480 组中文历史报关名有多个候选，1,803 组英文候选不统一，约 801 组命中粗略风险词，需要人工复核策略。
- [declaration_name_prompt.md](C:\Projects\z\zname\declaration_name_prompt.md:1) 可作为 v1 提示词基础，但服务实现必须使用结构化 JSON Schema 输出，而不是只靠 prompt 约束。参考 OpenAI 官方 [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) 和 [Responses API](https://platform.openai.com/docs/api-reference/responses)。

## 服务设计

- 新建独立 NestJS HTTP 服务：`declaration-name-service`，ERP 前端只调用该服务，不直接接触模型 API key。
- 使用 MySQL `foreign_trade`；现有消费/回写表包括 `dms_shipment_item.declaration_name/customs_declaration_name_eng`、`dms_declaration_item.declaration_name/customs_declaration_name_eng`。
- 核心流程：标准化输入 -> 查映射 -> 缺失则创建生成任务 -> 模型生成 -> 规则校验 -> 高置信自动通过或进入复核 -> 审核通过后可回写 DMS 明细。
- 模型调用采用 OpenAI Responses API，输出字段固定为 `declarationName`、`customsDeclarationNameEng`、`confidence`、`reviewRequired`、`reviewReason`；模型名通过环境变量配置，首轮 2,308 组建议用当前高准确模型跑基线评估。
- 自动通过默认规则：`confidence >= 0.90`、`reviewRequired=false`、中英文非空、英文全大写、未命中强制复核词、中文/英文长度在限制内；否则进入人工审核。

## 数据与接口

- 新表 `declaration_name_mapping`：保存原始 `name/name_eng`、归一化 key、标准中英文报关名、置信度、状态、复核原因、prompt/model 版本、审批人、审批时间、创建/更新时间；唯一键为 `normalized_name + normalized_name_eng`。
- 新表 `declaration_name_generation_job`：保存批量生成任务、输入数量、成功/失败/待审数量、状态和错误信息。
- 新表 `declaration_name_audit_log`：记录模型建议、人工修改、审批、驳回、回写动作，便于追责。

- `POST /api/declaration-names/resolve`：前端传单条或批量 `{ name, nameEng, shipmentItemId? }`，返回已审核结果、待审核状态或自动创建生成任务。
- `POST /api/declaration-names/generate`：批量提交新映射生成任务，返回 `jobId`。
- `GET /api/declaration-names/jobs/:id`：查询任务进度。
- `GET /api/declaration-names/reviews`：查询待人工复核列表，支持按风险原因、置信度、关键词筛选。
- `POST /api/declaration-names/mappings/:id/approve`：审核通过，可带人工修正后的中英文报关名。
- `POST /api/declaration-names/mappings/:id/reject`：驳回并记录原因。
- `POST /api/declaration-names/writeback`：按 `shipmentItemIds` 或映射 key 回写 `dms_shipment_item`，如对应 `dms_declaration_item` 已生成也同步更新。

## 实施步骤

- 导入现有 `dms_declaration_mapping_template.csv` 到 `declaration_name_mapping`，保留历史候选和 `row_count` 作为模型上下文。
- 将现有 prompt 固化为 `prompt_version=v1`，补充 JSON Schema、风险词规则和输出校验器。
- 实现 NestJS 模块：Mapping 查询、Generation Worker、Review 审核、Writeback 回写、Audit Log。
- ERP 前端接入三个页面能力：商品行标准名查询/生成按钮、待复核列表、审核编辑弹窗。
- 首轮跑 2,308 组生成任务，人工复核低置信和风险项，通过后再开放前端在线使用。

## 测试与验收

- 单元测试：归一化函数、唯一键生成、模型输出 schema 校验、自动通过/强制复核规则。
- 集成测试：批量 resolve 去重、重复请求幂等、任务失败重试、审批后状态变更、回写 DMS 字段。
- 数据验收：同一 `name + name_eng` 永远返回同一标准名；低置信、冲突候选、电池/充电器/刀片/配件等风险品类必须进入复核。
- 前端验收：批量查询 100 条以内可稳定返回；缺失项显示“生成中/待复核/已通过”；审核通过后再次查询立即命中缓存。
- 回写验收：只回写已审核通过的映射；回写动作有审计日志；不会覆盖人工锁定或已驳回记录。

## 默认假设

- 技术栈采用 NestJS + MySQL，鉴权复用 ERP 的登录态/JWT，由服务端按角色区分查询、审核、回写权限。
- 服务允许直接回写 DMS 明细表，但只在前端确认或审核通过后的显式回写接口中执行。
- 本服务只处理报关中英文品名标准化，不生成 HS Code、申报要素、计量单位或价格信息。
