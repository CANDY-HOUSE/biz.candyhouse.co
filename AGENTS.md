# Biz3

Biz 负责浏览器和 Android / iOS Web APP 的 UI、业务逻辑、状态、数据和云端请求。原生壳提供平台能力，Bridge 只负责通信。架构见 README。

## 中心思想（来自 CEO Jerming）

1. **以项目架构师的全局视角去实作去改。** 不要东一块补丁西一块补丁。先看懂整体，找到问题的根，在根上改一次。
2. **亲眼做全量测试。** PC 浏览器、Android 和 iOS 的 APP 及手机浏览器、浅色与深色模式、多语言，都要测到。没看过的不能说「没问题」；没测到的范围要明讲。
3. **Apple, Inc. 风格。** 简洁、一致、留白充足。代码也一样：越少越好。
4. 同一件事只留一套写法。不要 workaround，不要备份文件，不要留下没人用的代码。
5. 没确认的事不要瞎说瞎猜，给我确认清楚。
6. 影响到的每个页面都要测，不是抽样。
7. 汇报时分清楚：哪些是量测过的，哪些是亲眼看过的，哪些没测。

## 改动范围

- 只维护当前 Web APP。清除旧版原生 APP 专用的兼容和迁移逻辑、废弃接口及无用依赖。
- Biz 发布即影响三端。检查浏览器和两端壳的分支，判断 APP 模式只用 `isAppHome`。
- 原生通信统一走 `src/services/appBridge.js`。改协议时核对两端接口名、参数和返回结构，协调发布顺序。
- OS2（Sesame 3 / 4、Bot 1、Bike 1）和 WiFi Module 2 只修已发现的 Bug，不新增功能。

## 约定

- 业务代码不区分平台。平台差异集中在 `appBridge.js` 的 `appShells`。新增变量和注释用 APP 级命名，不写 Android / iOS，不顺手改已有标识符。
- 页面路径用 `src/routes/manifest.js` 的 `PATHS`。新增路由在该文件登记，在 `routes.js` 映射组件。
- 云端请求只有三种发法（`hooks/useCallbacks.js`）：读取用 `read()`（数据变了页面自己更新）；只问一次的读取用 `once()`，上一行注释写「只問一次：原因」（等云端接入 `live()` 的写「只問一次（Live: todo）：原因」）；写入、指令用 `write()`，op 写成字面值或常量的成员；查不到值的（由参数带进来）上一行注释写「寫入：原因」。`useCallbacks()` 的结果当场解构。不经这个 hook 的请求层用 `hooks/useWebSocket` 的 `sendOnce` / `sendWrite`（规则相同；放进对象只能写在 `createEventRecordingRequests({ once: sendOnce, write: sendWrite }, …)` 的第一个参数里）。
- 提交时 `tools/check-reads.mjs` 核对发法并给出改法；云端记成订阅却没用 `read()` 发的，连开发环境（`REACT_APP_BIZ_ENV=dev`）的页面收到回包时控制台报错并写明 op。
- 界面文案走 i18n，四语同步维护 `src/i18n/<lang>/<命名空间>.json`，每个文件只放同名顶层命名空间。权限 ID、内置角色名等数据只在显示时翻译。
- 蓝牙设置项只按机型能力决定是否显示，未连接或未读到值也保留。APP 蓝牙未连接时控件设为 `disabled`，由页顶 `BleStatusBar` 统一说明原因。
- 沿用 `theme/appHomeStyle.js` 的 `ios` 和 `components/SettingsGroup.js` 的分组灰底、圆角卡片、列表和开关。排查页面时同步修正任务范围内的风格偏差。
- 颜色取 MUI 的 `text.*`、`background.*` 或 `ios`，仅品牌色、二维码底色等固定色例外。
- `master` 同步到公开仓库。含密钥或内部配置的文件须在同一提交中加入 `.github/workflows/sync-to-public.yml` 的排除项。编译或运行所需的公开版放在 `public-overlay/` 同路径，配置项变更时同一提交更新。

### 弹窗与菜单

- 弹窗用 `components/Sheet.js` 的 `Sheet`，单行输入用 `NameSheet`。全局弹窗 `setModalContent` 共用同一外壳。
- 内容用 `SheetText`、`SheetField`、`SheetLabel`、`SheetNote`、`SheetAction`，已选项用 `SheetPicks`。
- 标题和顶栏操作只由 `useModalBar` 提供。需要取消和确认时传 `onConfirm`。内容超过手机一屏时传 `page`，手机全屏、宽屏居中。
- 底部操作菜单、表格确认和选择用 `ActionMenu` + `ActionMenuItem`。删除有连带影响时用 `DataTable` 的 `deleteNote`，由 `Sheet` 显示红色确认按钮。
- 整块内容从底部滑出用 `Drawer`。圆形「+」下拉用 `AppPlusMenu`，其他依附控件的下拉菜单才用 MUI `Menu` + `pullDownMenuSx`。

### 表格与列表

- 多列列表用 `components/biz/device/DataTable.js`。卡片外观和窄屏按条展示统一由 `tableSkin.js` 处理。整页列表显式传 `wholePage`。
- 数据源提供 `xxxLoaded`，传 `loading={!xxxLoaded}`。加载中转圈，`wholePage` 用整页转圈。卡片式列表空时用 `ListEmpty`，`DataTable` 空时文案显示在白色卡片里。加载完成且无记录才显示空状态文案，只保留标题和新增入口。其余要等云端的内容直接用 `components/deferredComponent.js` 的现成零件，不另做新的：有内容画内容，失败 → `FailureRetry`，未答 → `DeferredLoading`（整页 `PageLoading`），答了且空才显示空说明。
- 点「選択」后才显示勾选圈和批量操作。搜索用 `DataSearch`，导出用 `ExportMenu`。
- 新增只用首行搜索框右侧的圆形「+」。`DataSearch` 传 `onAdd`，表格传 `callAdd`，空列表传 `ListEmpty` 的 `onAdd`。弹窗用 `AddSheet`。由原生页面新增时不传弹窗内容、不显示该按钮。
- 全局弹窗选设备或成员用 `components/biz/CheckTable.js`，支持单选和多选。

### 页面与控件

- 标题栏用 `PageHeader`。自定义时外层用 `<header>`，供 `hooks/usePageColors.js` 取 APP 状态栏颜色。
- PC 设置页用 `components/PcGrouped.js` 的 `PcPage`、`PcSection`、`PcRow`。控件放不下时由 `PcRow` 自动换行。
- 卡片和暗证番号详情用 `components/biz/device/CardDeviceInfo.js` 的 `DetailPage`、`DetailGroup`、`DetailRow`。
- 点文字编辑用 `EditableText`，仅标记可改名用 `EditMark`。原地展开用 `DisclosureChevron`，自绘细线图标放在 `LineIcon`。
- 两三项单选用 `Segmented`。选项多或带说明时在选中行末打勾，弹窗用 `CheckTable.js` 的 `CheckRow`。
- 日期时间用 `components/biz/device/CmDataPicker.js`，日历样式在 `styles/global.css`。Stripe 外观用 `components/biz/payment/CmPay.js` 的 `stripeAppearance`。

### 失败提示

- `hooks/useFailureToast.js` 中，异常捕获用 `useOperationFailed`，状态驱动用 `useFailureToast`。
- 原生壳原样传递系统或 SDK 原因，提示句由 Biz 翻译。用 `services/operationFailure.js` 的 `failureMessage` 在句后用括号附上后端代码、原生原因或异常原文，不吞掉或过滤。
- 重试用普通按钮，输入无效时用 `canConfirm` 禁用确认。除聊天消息发送失败标记外，不显示红字报错。

### 设备设置子页

- PC 子页在详情面板内打开，APP 使用独立路由。统一用 `components/settingsSubPage.js` 的 `useSettingsNavigate`、`useSettingsBack`、`useSettingsSearchParams`、`useSettingsLocationState`，不直接用 router hook。
- 新增子页在 `manifest.js` 设 `settingsSubPage: true`、`access: 'always'`，并登记到 `SettingsSubPageHost` 的 `pages`。访问权由设备钥匙等级决定，不看侧栏权限。

## 验证

- 测试写在 `qa/<业务>/<名称>.test.mjs`，自动进入 `yarn verify` 和按需测试，不用登记。共用的辅助放 `qa/support/`。`tools/` 只放提交时运行的 `check-*.mjs`，放错位置无法提交。
- 运行 `yarn verify`（ESLint、Prettier、i18n、路由、请求发法、测试位置和 Node 测试）。既有例外见 `.eslintrc.js` 的 `overrides`，新文件不加豁免，不逐行关闭规则。
- 共用组件同时检查浏览器和 APP 布局。APP 预览（`/?appHome=1&fromType=app`）可辅助排查，无 Bridge。
- 浅色、深色下逐页检查 `ja`、`en`、`zh-CN`、`zh-TW`，确认翻译、排版和长文案。BLE、扫码、NFC 等用真机验证。
