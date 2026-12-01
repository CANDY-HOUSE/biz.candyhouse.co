# Biz3

Biz 是 PC、Android Web APP、iOS Web APP 三端共用的 UI 与业务逻辑；原生壳只提供平台能力，Bridge 只负责通信。架构见 README。

## 改动范围

- 任何改动三端同时生效：确认 PC、Android、iOS 都不受影响，包括按壳环境判断的分支。
- Biz 发布即生效，壳需要用户更新：依赖新 Bridge 接口时，要考虑壳尚未更新的情况。
- 只维护 PC、Android Web APP、iOS Web APP。旧版原生 APP 不再新增兼容；已有的兼容代码保留不删（如 `biz3utils.js` 的 `iOSHandler` / `AndroidHandler`）。

## 约定

- 与原生通信统一走 `src/services/appBridge.js`，Android 与 iOS 接口一致，业务代码不区分平台。
- 新增的变量名和注释不出现 Android / iOS 等平台字样，用 APP 级命名（如 `APP_IOT_HISTORY_PREFIX`），按平台取值集中在 `appBridge.js` 的 `appShells`。已有标识符（如 `isAndroidShell`）不顺手改名。
- 页面路径用 `src/routes/manifest.js` 的 `PATHS`，不写路径字面量；新增路由在 `manifest.js` 登记数据、在 `routes.js` 映射组件。
- 界面文案全部走 i18n：放在 `src/i18n/<lang>/<命名空间>.json`，一个文件只放与文件名同名的顶层命名空间，新命名空间新建文件；四种语言同时补齐；权限 ID、内置角色名等数据值不翻译，只在显示时翻译。
- 需要蓝牙的设备设置项只按机型能力决定显示与否，不因蓝牙未连接或尚未读到值而隐藏；APP 蓝牙未连接时控件置灰（`disabled`），原因由页面顶部的 `BleStatusBar` 统一说明，控件自身不再弹提示。
- 颜色用主题色（MUI palette 的 `text.*` / `background.*`，或 `appHomeStyle.js` 的 `ios`），不写死色值，否则深色模式下不跟随；品牌色、二维码底色等固定色除外。`grey.*`、`common.black` 不随外观切换，不要用。
- 页面标题栏用 `PageHeader`；自己实现时外层用 `<header>` 标签，APP 状态栏按它取色（`hooks/usePageColors.js`）。
- 本仓库推送 master 后同步到公开仓库：新增含密钥或内部配置的文件时，同一提交中在 `.github/workflows/sync-to-public.yml` 加排除规则。

## 验证

```bash
yarn lint
yarn check-format
node tools/check-i18n.mjs
node tools/check-routes.mjs
```

BLE、扫码、NFC 等原生能力需在 Android / iOS 壳中验证。
