# Biz3

Biz 是 PC、Android Web APP、iOS Web APP 三端共用的 UI 与业务逻辑；原生壳只提供平台能力，Bridge 只负责通信。架构见 README。

## 中心思想（来自 CEO Jerming）

1. **以项目架构师的全局视角去实作去改。** 不要东一块补丁西一块补丁。先看懂整体，找到问题的根，在根上改一次。
2. **亲眼做全量测试。** Mac 上的 Chrome、iOS 模拟器上的 APP 和 Safari、Android 真机上的 APP 和 Chrome、浅色与深色模式、多语言，都要测到。没看过的不能说「没问题」；没测到的范围要明讲。
3. **Apple, Inc. 风格。** 简洁、一致、留白充足。代码也一样：越少越好。
4. 同一件事只留一套写法。不要 workaround，不要备份文件，不要留下没人用的代码。
5. 没确认的事不要瞎说瞎猜，给我确认清楚。
6. 影响到的每个页面都要测，不是抽样。
7. 汇报时分清楚：哪些是量测过的，哪些是亲眼看过的，哪些没测。

## 改动范围

- 任何改动三端同时生效：确认 PC、Android、iOS 都不受影响，包括按壳环境判断的分支。
- Biz 发布即生效，壳需要用户更新：依赖新 Bridge 接口时，要考虑壳尚未更新的情况。
- 只维护 PC、Android Web APP、iOS Web APP。旧版原生 APP 已停用，不保留兼容代码；判断是否在 APP 内只用 `isAppHome`。
- OS2 设备（Sesame 3 / 4、Bot 1、Bike 1）和 WiFi Module 2：只修已发现的 bug，不新增功能。

## 约定

- 与原生通信统一走 `src/services/appBridge.js`，Android 与 iOS 接口一致，业务代码不区分平台。
- 新增的变量名和注释不出现 Android / iOS 等平台字样，用 APP 级命名（如 `APP_IOT_HISTORY_PREFIX`），按平台取值集中在 `appBridge.js` 的 `appShells`。已有标识符（如 `isAndroidShell`）不顺手改名。
- 页面路径用 `src/routes/manifest.js` 的 `PATHS`，不写路径字面量（`navigate` 里的由 lint 拦截）；新增路由在 `manifest.js` 登记数据、在 `routes.js` 映射组件。
- 界面文案全部走 i18n：放在 `src/i18n/<lang>/<命名空间>.json`，一个文件只放与文件名同名的顶层命名空间，新命名空间新建文件；四种语言同时补齐；权限 ID、内置角色名等数据值不翻译，只在显示时翻译。
- 需要蓝牙的设备设置项只按机型能力决定显示与否，不因蓝牙未连接或尚未读到值而隐藏；APP 蓝牙未连接时控件置灰（`disabled`），原因由页面顶部的 `BleStatusBar` 统一说明，控件自身不再弹提示。
- 界面统一为苹果（iOS）风格：分组灰底、圆角卡片、分组列表、iOS 开关。新增页面按这个风格做，复用 `theme/appHomeStyle.js` 的 `ios` 和 `components/SettingsGroup.js` 的分组样式，不另起一套；排查页面时，不符合这个风格也算问题，在任务范围内的一并改，范围外的只提醒。
- 颜色用主题色（MUI palette 的 `text.*` / `background.*`，或 `appHomeStyle.js` 的 `ios`），不写死色值，否则深色模式下不跟随；品牌色、二维码底色等固定色除外。`grey.*`、`common.black` 不随外观切换，不要用（lint）。
- 本仓库推送 master 后同步到公开仓库：新增含密钥或内部配置的文件时，同一提交中在 `.github/workflows/sync-to-public.yml` 加排除规则；公开仓库编译或运行要用到它时，在 `public-overlay/` 的同一路径放公开版，同步时覆盖过去；被排除的文件新增或改动配置项时，同一提交更新这份公开版。

### 组件

要做左列的事时用中列的组件，不另写一套。标「lint」的由 `.eslintrc.js` 拦截。

| 要做的                                                                   | 用                                                                                                                                                                        | 说明                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 弹窗                                                                     | `components/Sheet.js`：`Sheet`、只填一行的 `NameSheet`；内容用 `SheetText` / `SheetField` / `SheetLabel` / `SheetNote` / `SheetAction`，「选进来的一组项」用 `SheetPicks` | 不直接写 MUI 的 `Dialog` / `Modal`（lint）；全局弹窗（`setModalContent`）的外壳也是它                                                                                                                                    |
| 弹窗的标题、「取消 / 确定」                                              | `Sheet.js` 的 `useModalBar`，要「取消 / 确定」时连 `onConfirm` 一起给                                                                                                     | 标题只有这一个出处，外壳和页面不另传；按钮在弹窗顶栏，不在内容底部另画                                                                                                                                                   |
| 内容比手机一屏长的弹窗（选择清单、付款表单）                             | 给 `page`                                                                                                                                                                 | 手机上从底部升起盖满整屏，宽屏仍是居中的卡片；不另写全屏弹窗                                                                                                                                                             |
| 「点一项后选做什么」的底部操作菜单；表格里的确认和选择（删除、导出格式） | `components/ActionMenu.js`（`ActionMenu` + `ActionMenuItem`）                                                                                                             | 不直接写 `Drawer`，不用 MUI 的 `Menu`；删了会连带发生什么要说明时（`DataTable` 的 `deleteNote`）改用 `Sheet` 的红色确认                                                                                                  |
| 从底部滑出、里面是一整块内容的面板（滚轮、设备列表）                     | `Drawer`                                                                                                                                                                  |                                                                                                                                                                                                                          |
| 「从它所属的控件下拉」的小菜单（右上角的账号切换、语言）                 | MUI 的 `Menu`，样子取 `theme/appHomeStyle.js` 的 `pullDownMenuSx`                                                                                                         | `Menu` 只用于这一种                                                                                                                                                                                                      |
| 圆形「+」按钮下拉的菜单（首页右上角、暗证番号页的「+」）                 | `components/AppPlusMenu.js`                                                                                                                                               | 两处同一个样子；别的下拉菜单仍用上一行的 `Menu`                                                                                                                                                                          |
| 数据表格（成员、群组、卡片、暗证番号这类多列、可多选的列表）             | `components/biz/device/DataTable.js`，外观在 `components/biz/device/tableSkin.js`（灰底上一张圆角卡片、圆形勾选、细分隔线）                                               | 不在页面里另写表格主题；手机宽度下每条记录是一块（名字作标题，其余每列一行「列名 … 值」），也在 `tableSkin.js` 里，页面不为窄屏另写列表                                                                                  |
| 表格就是整个页面的列表页（成员、群组、角色、卡片）                       | 给 `wholePage`                                                                                                                                                            | 直接坐在页面的灰底上，第一行与卡片式列表同位；不靠别的参数去猜                                                                                                                                                           |
| 列表的读取中与空状态                                                     | 传 `loading={!xxxLoaded}`；空状态用 `ListEmpty`                                                                                                                           | 各数据源统一暴露 `xxxLoaded`（`cardsLoaded`、`deviceGroupsLoaded` 等）；还没读到显示转圈（`wholePage` 是整页的转圈），读到了一条都没有才显示「まだありません」；没有行可列时只剩标题、新增和这一句，不画搜索框和空的表头 |
| 多选                                                                     | 点「選択」才进入多选                                                                                                                                                      | 平时不显示勾选圈；对选中的行做的事（删除、连携、发钥匙）只在多选时出现                                                                                                                                                   |
| 搜索                                                                     | `DataSearch`                                                                                                                                                              | 不用表格库自带的筛选弹层                                                                                                                                                                                                 |
| 列表的「新增」                                                           | 第一行右端、搜索框后面的圆形「+」：`DataSearch` 的 `onAdd`（表格传 `callAdd`，空列表传 `ListEmpty` 的 `onAdd`），它打开的弹窗由 `AddSheet` 承载                           | 只有这一个位置，不放右下角悬浮按钮；APP 里由原生自己的画面新增的列表，不给弹窗内容，也就没有这个按钮                                                                                                                     |
| 导出                                                                     | `components/ExportMenu.js`（圆形分享按钮 + 底部选格式）                                                                                                                   | 不为每种格式各放一个图标按钮                                                                                                                                                                                             |
| 全局弹窗里选设备 / 选成员                                                | `components/biz/CheckTable.js`（搜索框 + 分组列表，单选或多选）                                                                                                           | 不另写选择列表                                                                                                                                                                                                           |
| 卡片 / 暗证番号的详情页                                                  | `components/biz/device/CardDeviceInfo.js` 的 `DetailPage` / `DetailGroup` / `DetailRow`                                                                                   |                                                                                                                                                                                                                          |
| PC 的设置类页面                                                          | `components/PcGrouped.js`（`PcPage` / `PcSection` / `PcRow`）                                                                                                             | `PcRow` 放不下时控件自己换到标签下一行，页面不按屏宽另排                                                                                                                                                                 |
| Stripe 的表单外观                                                        | `components/biz/payment/CmPay.js` 的 `stripeAppearance`                                                                                                                   |                                                                                                                                                                                                                          |
| 页面上「点了就改」的文字                                                 | `EditableText`（文字 + 小铅笔，弹出 `NameSheet`）                                                                                                                         | 只需要标出「可改名」时用 `EditMark`                                                                                                                                                                                      |
| 原地展开的行                                                             | `DisclosureChevron`                                                                                                                                                       |                                                                                                                                                                                                                          |
| 自绘的细线图标                                                           | 画在 `LineIcon` 里                                                                                                                                                        |                                                                                                                                                                                                                          |
| 两三项里选一项（页签、单位、钥匙权限）                                   | `components/Segmented.js` 的分段选择                                                                                                                                      | 不用 `Radio` / `ToggleButtonGroup` 另画（lint）                                                                                                                                                                          |
| 项多或每项带说明的单选清单                                               | 选中的那行行尾打勾（弹窗里用 `CheckTable.js` 的 `CheckRow`）                                                                                                              | 不画圆钮                                                                                                                                                                                                                 |
| 选日期时间                                                               | `components/biz/device/CmDataPicker.js`                                                                                                                                   | 日历的样子在 `styles/global.css`                                                                                                                                                                                         |
| 页面标题栏                                                               | `PageHeader`                                                                                                                                                              | 自己实现时外层用 `<header>` 标签，APP 状态栏按它取色（`hooks/usePageColors.js`）                                                                                                                                         |

### 失败提示

- 用 `hooks/useFailureToast.js`：在 catch 里用 `useOperationFailed`，页面用一个「失败了」的状态记结果时用 `useFailureToast`。
- 失败不掩盖：底层给了原因（后端代码、原生壳的原因、异常原文）就原样带上，翻译好的句子在前、原因用括号附在后面（`services/operationFailure.js` 的 `failureMessage`），不吞掉、不过滤；只要不让页面崩溃即可。
- 句子只在 Biz 写：原生壳不写句子，只把系统、SDK 给的值原样传上来。
- 不在页面上放红色横幅（`Alert severity="error"`，lint），需要重试就留一个普通的「重试」按钮。界面上不写红字报错：填的内容不对时，弹窗右上角的按钮按不了（`canConfirm`）；聊天里某条消息发送失败的标记除外。

### 设备设置的下一级页面

- 从设备设置里打开的下一级页面（改名、卡片、红外遥控器等）用 `components/settingsSubPage.js` 的 `useSettingsNavigate` / `useSettingsBack` / `useSettingsSearchParams` / `useSettingsLocationState`，不直接用 router 的同名 hook：PC 上它们开在详情面板的栏内，APP 上仍是各自的路由。
- 新增这类页面在 `manifest.js` 的路由上标 `settingsSubPage: true`（权限固定为 `'always'`，由设备的钥匙等级决定谁能进，不看侧栏页面权限），并登记到 `SettingsSubPageHost` 的 `pages`；`check-routes` 会核对两边一致。

## 验证

```bash
yarn verify
```

`yarn verify` 依次跑 `lint`、`check-format`、`check-i18n`、`check-routes`。ESLint 在 `yarn dev` / `yarn build` 编译时和提交时都会跑，error 级的规则会让编译和提交失败；`check-i18n`、`check-routes` 在提交时跑。约定之前的写法和确有需要的例外登记在 `.eslintrc.js` 的 `overrides` 里，不在代码里逐行关规则。

界面改动除自动检查外，还要在浏览器里实际看：

- 界面：PC 模式（`http://localhost:3000`）和 APP 预览（`/?appHome=1`），改到哪种看哪种，共用组件两种都看。
- 明显影响界面的改动（新页面或新组件、布局 / 样式 / 颜色调整、可能截断或溢出的长文案）：浅色、深色（`localStorage.bizAppearance`）都看；`ja`、`en`、`zh-CN`、`zh-TW` 都看，确认没有漏翻和写死的文案，长文案不截断、不溢出。`check-i18n` 只保证各语言 key 齐全、代码里写的 key 存在、每个 key 在 `src` 里有人用，不代表显示正确。
- 沿用已有组件加一行、一个按钮，或增改短文案：在当前外观、当前语言下看一遍即可。

BLE、扫码、NFC 等原生能力需在 Android / iOS 壳中验证。
