# 简账 · PocketLedger

![License: MIT](https://img.shields.io/badge/License-MIT-0f766e.svg)
![Platform: Android, Mac/PC & Offline Web](https://img.shields.io/badge/Platform-Android%20%7C%20Desktop%20%7C%20Standalone%20HTML-059669.svg)
![Network Permission: None](https://img.shields.io/badge/Network%20Permission-None%20(Air--gapped)-0284c7.svg)
![TypeScript + React + Capacitor](https://img.shields.io/badge/Stack-React%2019%20%C2%B7%20TS%207%20%C2%B7%20Capacitor%209-334155.svg)

**纯本地、零服务器、Android 物理无网络权限**的多源个人账单合并与智能归类记账软件。

专为中国个人高频多渠道消费场景设计：一键把 **微信支付、支付宝、京东、美团、招商银行电子流水 PDF** 及通用 CSV/Excel 合并成一本干净、不重复、自动扣减退款与 AA 冲抵的个人总账。

---

## 为什么做简账？

日常消费同时经过「电商/生活平台 → 微信/支付宝 → 银行卡」，直接导入传统记账软件往往会遇到四大痛点：
1. **跨渠道重复计账**：一笔消费在京东、微信、招行出现 3 条记录；美团月付/京东白条次月还款又算一遍支出。
2. **商品信息丢失**：银行流水只写「财付通 / 银联快捷」，支付宝亲情卡只写代付方，看不清实际买了什么。
3. **退款与 AA 虚增花销**：7 天无理由退款、群收款 AA、出差报销分别独立存在，月度真实净消费算不清。
4. **隐私安全顾虑**：个人完整收支、薪资与卡内余额上传第三方云端始终存在泄露风险。

**简账 PocketLedger** 选择彻底回归本机：全部文件解析、跨渠道对账、分类规则学习与 IndexedDB 存储均在手机/浏览器本地完成，Android 安装包清单物理移除 `INTERNET` 权限。

---

## 核心特性

- **物理离线 · 隐私零妥协**
  - Android 原生 `AndroidManifest.xml` 移除所有网络与后台定位权限（可随时通过 `apkanalyzer manifest permissions` 验证）。
  - 支持将全量数据导出为 `.json` 备份（含原始凭证、手工分类覆盖、规则、预算与批注）保存至个人网盘或文件传输助手，也支持导出格式化 `.xlsx` 对账明细表。
  - Android 支持系统级「**分享 / 打开方式 → 简账**」，在微信、邮箱或文件管理器中点击账单文件即可直接导入。
- **五大主流账单直读 + 通用表格向导**
  - **微信支付（`.xlsx` / `.csv`）**：精确还原 Excel 序列号时间（无时区偏差），自动识别零钱通/提现/信用卡还款等中性内部流转。
  - **支付宝（`.csv` / `.xlsx`）**：自适应 `UTF-8 / GB18030` 编码，剥离立减后缀，过滤 0 元单，精准识别「交易关闭 + 退款成功」资金闭环与亲情卡代付。
  - **京东交易流水（`.csv` / `.xlsx`）**：解析 `764.34(已退款563.57)` 等内嵌退款附注、拆单同单号与京东白条还款。
  - **美团账单（`.csv` / `.xlsx`）**：按实付金额记账并提取立减标签，自动识别美团月付还款与小象超市部分退差价。
  - **招商银行电子流水（`.pdf`）**：内置本地 `pdfjs-dist` Worker，按矢量坐标聚类还原换行对手方名称，校验连续账户余额并过滤朝朝宝理财流转。
  - **通用 CSV / Excel**：遇到未识别模板自动弹出可视化列映射向导，支持单列正负金额与「独立支出列 + 独立收入列」银行报表。
- **三层跨渠道对账引擎**
  ```text
  消费场景层（京东 / 美团）
         │  [按毫秒时间窗 + 金额 + 平台Hint 匹配，补全真实商品标题]
         ▼
  支付钱包层（微信 / 支付宝）
         │  [按卡尾号 + 0~1天清算窗 + 1:1 / N:1 合并支付，补全亲情卡商户]
         ▼
  银行清算层（招商银行 PDF 等）
         ├─► 自动消重「美团月付 / 京东白条」次月银行还款流水
         └─► 智能检出「银行随机立减」导致的微量差额疑似重复项，交由用户确认以实扣为准
  ```
- **真实净支出与多维统计**
  - 自动按订单号或商户启发式关联退款；收入/群收款支持手动关联「冲抵某笔支出」。
  - **大额支出按月分摊（权责发生制）**：房租、买电脑/保险可设置为按 $N$ 期分摊，支持「现金流水 ↔ 按月分摊成本」一键切换对比。
  - **专项 `#标签` 与待报销看板**：支持对筛选结果批量打 `#旅行`、`#装修`、`#出差` 标签聚合花销，并追踪垫付未收回余额。
  - **周期订阅雷达 & 消费洞察**：自动识别按月/按季/按年续费项目与下次扣款日；提供月度总预算、分类子预算进度条及环比波动洞察。
  - 交互式 **SVG 分类占比环形图**、**月度收支趋势柱状图**、固定/大额支出隔离及银行卡最新余额卡片。
- **自定义分类（自动推荐图标）& 多条件规则**
  - 新增自定义分类时根据名称**自动匹配推荐图标与配色**，同时支持从 36 枚图标与 12 种配色中微调。
  - 归类规则支持叠加金额区间（如 `≤ ¥25` 归为早餐咖啡）、限定账户与自动打标签；单独修改备注不会误锁自动分类。
- **离线加密备份、隐私锁与桌面快捷方式**
  - 基于浏览器原生 **WebCrypto AES-256-GCM + PBKDF2** 提供 `.plbak` 加密备份导出与口令解密恢复。
  - 支持 **浅色 / 深色 / 跟随系统** 主题、应用 PIN 码 & Android 锁屏生物识别验证、后台模糊防偷窥，以及桌面长按「记一笔 / 导入账单」App Shortcuts。

---

## 各平台账单导出速查

| 平台 | 推荐格式 | App 内导出路径参考 |
| --- | --- | --- |
| **微信支付** | `.xlsx`（解压后） | 我 → 服务 → 钱包 → 账单 → 常见问题 / 下载账单 → 用于个人对账 |
| **支付宝** | `.csv`（解压后） | 我的 → 账单 → 右上角「…」→ 开具交易流水证明（个人对账） |
| **京东** | `.csv` | 我的 → 我的钱包 / 账单 → 账单导出 |
| **美团** | `.csv` | 我的 → 钱包 → 账单 → 右上角账单导出 |
| **招商银行** | `.pdf` | 招商银行 App → 收支 / 流水打印 → 电子版流水（无需显示完整卡号，带交易对手方） |

> 提示：微信/支付宝/京东/美团导出的压缩包在系统自带文件管理器中解压得到 `.xlsx` / `.csv` 后，直接在简账「导入」页多选导入即可。

---

## 架构设计（Deep Modules & Extension Seams）

代码库遵循 **深模块（Deep Modules）** 设计原则——将复杂的领域逻辑封装在少量高内聚、可单测的模块接口之后：

| 模块 | 路径 | 职责与核心接口 |
| --- | --- | --- |
| **数据源目录** | [`src/core/sources.ts`](src/core/sources.ts) | `SOURCE_CATALOG` 单一数据源定义（`commerce` / `wallet` / `bank` 三层语义与展示徽标） |
| **账单解析适配器** | [`src/core/parsers/`](src/core/parsers/index.ts) | `parseBillFile(buffer, fileName, registry)` 单次解码文件并通过 `TableStatementAdapter` / `PdfStatementAdapter` 接缝分发 |
| **三层对账引擎** | [`src/core/merger.ts`](src/core/merger.ts) | 纯函数 `reconcileLedger(sourceRecords, rules, overrides)`，按 Tier 驱动执行三层消重、退款关联与立减检测 |
| **智能归类器** | [`src/core/categorizer.ts`](src/core/categorizer.ts) | `classifyTransaction` 按「手动覆盖 → 自定义规则 → 内置商户库 → 平台原分类 → 跨业态平台兜底」五级判定 |
| **纯统计计算** | [`src/core/analytics.ts`](src/core/analytics.ts) | `computePeriodSummary`、`computeMonthlyTrend`、`computeLatestBankBalances` 等无副作用聚合计算 |
| **本地账本仓储** | [`src/core/ledgerStore.ts`](src/core/ledgerStore.ts) | `createLedgerStore(db, registry)` 统一管理导入批、撤销、合并/拆解、规则持久化与 JSON 备份恢复 |

### 如何扩展一个新的银行或电商账单？

无需修改对账引擎或 UI 代码，只需在 `src/core/parsers/` 新增一个 Adapter 并注册即可：

```ts
import type { TableStatementAdapter } from './registry';
import { createColumnIndex, findHeaderRowIndex } from './tabular';

export const myBankAdapter: TableStatementAdapter = {
  source: 'cmb', // 或在 sources.ts 新增对应银行源并设为 tier: 'bank'
  name: '示例银行',
  requiredHeaders: ['记账日期', '交易金额', '摘要'],
  matches: (matrix) => findHeaderRowIndex(matrix, ['记账日期', '交易金额', '摘要']) >= 0,
  parseMatrix(matrix) {
    const idx = findHeaderRowIndex(matrix, this.requiredHeaders);
    const col = createColumnIndex(matrix[idx]);
    // 映射为 SourceRecord[] 并返回 ParseResult
    return { source: 'cmb', records: [], skippedCount: 0, warnings: [] };
  },
};
```

然后通过 `createParserRegistry({ tableAdapters: [myBankAdapter] })` 或加入 `DEFAULT_PARSER_REGISTRY` 即可自动接入三层对账与统计。

---

## 本地开发与构建指南

### 1. 前置环境
- **Node.js** `>= 24`
- **Java 21 + Android SDK**（仅构建 Android APK 时需要）

### 2. 常用命令

```bash
npm install
npm run test:run         # 运行单元测试与架构集成测试
npm run dev              # 启动本地 Web 开发服务器（Mac / Windows 浏览器预览）
npm run preview          # 预览本地构建产物并测试 PWA 离线缓存
npm run build            # TypeScript 类型检查 + Vite 离线构建至 dist/
npm run build:standalone # 打包全单文件自包含网页版 release/简账-PocketLedger-Standalone-v1.4.0.html
npm run cap:sync         # 构建 Web 产物并同步至 android/ 原生工程
```

### 3. 三种离线使用方式（全平台零服务器）

1. **Android 原生版**：下载 Release APK 安装，物理零网络权限，支持系统分享打开账单。
2. **独立单文件 HTML 版（Mac / Windows / Linux）**：运行 `npm run build:standalone` 或从 Release 下载单个 `.html` 文件，断网双击即可使用；若浏览器限制 `file://` 本地数据库，页面顶部会提示并在退出前提醒一键导出 `.json` / `.plbak` 备份（也可通过 `npx vite preview` 享受完整持久化 IndexedDB）。
3. **纯静态离线 PWA（iOS Safari / Mac Chrome / Edge / GitHub Pages）**：仓库内置 `manifest.webmanifest`、`sw.js` 与 `.github/workflows/pages.yml`，可「添加到主屏幕 / 安装为桌面应用」，首次加载后彻底离线运行。

> 若希望端到端验证本地真实账单目录，可设置环境变量运行集成测试：
> `POCKET_LEDGER_BILLS_DIR=/path/to/statements npm run test:run`

### 4. 构建 Android APK

```bash
cd android
# 国际网络环境：
./gradlew assembleRelease --no-daemon

# 若国内环境直连 Maven Central 较慢，可附加镜像脚本：
./gradlew assembleRelease --no-daemon -I init-mirrors.gradle
```

- 默认未配置密钥时使用 debug 签名；正式打包可通过 gitignored 的 `android/keystore.properties` 或环境变量 `ANDROID_KEYSTORE_PATH` / `ANDROID_KEYSTORE_PASS` / `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASS` 启用 release 签名。

---

## 开源协议

[MIT License](./LICENSE)
