# Biz3

[日本語](README.md) | [简体中文](README_zh-CN.md) | [English](README_en.md)

Biz3 is a React project providing the PC management console and Web App UI. The Web App uses a bridge to access native Bluetooth and platform capabilities.

**Biz owns business logic, the Web App host provides native capabilities, and Bridge handles communication.**

![Architecture](architecture.png)

## Related repositories

The app UI runs inside the Web App host's WebView.

- [SesameSDK_Android_with_DemoApp](https://github.com/CANDY-HOUSE/SesameSDK_Android_with_DemoApp): Android Web App host
- [SesameSDK_iOS_with_DemoApp](https://github.com/CANDY-HOUSE/SesameSDK_iOS_with_DemoApp): iOS Web App host

## Development

Node.js 20 (`.nvmrc`), Yarn 1.x. Production build: `yarn build`.

```bash
nvm use
yarn install --frozen-lockfile
yarn dev
```

Browsers default to PC mode. App preview: `http://localhost:3000/?appHome=1`. Validate BLE, QR scanning and NFC in the Web App host.

PC language: manual choice (`localStorage.bizLanguage`) > browser language > `ja`. The APP follows the system language (unsupported languages fall back to `en`).

## Environments

The APP entry point is set through its page URL configuration. The page URL and Biz cloud endpoints are separate settings.

- [Production](https://biz.candyhouse.co/)

Cloud connection settings are in `src/env_config.js` and `src/aws-exports.js`. `env_config.js` uses production by default and the development environment only when built with `REACT_APP_BIZ_ENV=dev`; the page URL does not change these settings. In the public repository, `env_config.js` always connects to the public environment and ignores this variable. A page-origin change also requires matching bridge trust and CORS settings; the new origin needs an initial online load.

## Startup and caching

```mermaid
flowchart LR
  Page[Online or cached page] --> Local[Local device data]
  Local --> List[Shared device list]
  Page --> Session[Session]
  Session --> Socket[WebSocket]
  Socket --> Remote[Online device data]
  Remote --> List
  Remote --> DB[Native persistence]
  List --> BLE[Native BLE]
```

The host loads the entry `/?appHome=1` once; Biz SPA routing handles all later page changes instead of loading a URL per page.

The home page reads local devices through the bridge first. Local and online data use the same device list. A complete online list updates the UI and is passed to the host for local persistence. Full keys support local BLE operation; cloud actions, registration and restricted-key signing require connectivity.

Guests sign `POST /web_route` with Cognito unauthenticated credentials to obtain a session token before connecting to WebSocket.

The page cache is registered only in the Web App host when Service Worker support is available; see `src/services/appPageCache.js`. Use a secure context such as HTTPS or localhost. Regular PC browsers and previews using only `appHome=1` do not initiate registration. Only public page assets are cached, excluding API responses, tokens and keys. HTML is network-first; the offline entry is updated after its assets are stored, and assets missing from `asset-manifest.json` are removed. Offline starts use the cached page. First use, an origin change or cleared cache requires an online load.

## Code entry points

| Path                                                            | Responsibility                                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| src/components/AppBootstrap.js                                  | Session startup + offline fallback                                                              |
| src/components/AppHomeRuntime.js                                | Cloud/BLE events, key handoff, navigation                                                       |
| src/components/AppOfflineDevices.js                             | Local data + shared device list + BLE                                                           |
| src/services/appBridge.js                                       | Trusted native bridge requests                                                                  |
| src/services/appSession.js                                      | Web/APP/guest session selection                                                                 |
| src/services/appOperations.js                                   | Existing socket app-operation adapter                                                           |
| src/services/deviceService.js + src/services/blePresentation.js | App mode, native device events and shared BLE status presentation                               |
| src/services/appPageCache.js + public/app-worker.js             | Automatic public page cache                                                                     |
| src/components/BackButton.js                                    | Shared PC and Web App back button                                                               |
| src/routes/manifest.js + src/routes/routes.js                   | Route paths, flags and menu (data) + component mapping                                          |
| src/api + src/websocket                                         | Existing business requests and socket lifecycle                                                 |
| src/i18n                                                        | ja / en / zh-CN / zh-TW UI strings: `<lang>/<namespace>.json`, one top-level namespace per file |

## Toast

All toasts use the shared `GSnackbar` (`src/components/SnackBar.js`); do not add other implementations. Call `setSnackbarValue` from `GlobalStateContext`.

```js
const { setSnackbarValue } = useContext(GlobalStateContext);
setSnackbarValue({ open: true, msg: t('...') });
```

Notifications with `severity: 'error'` are not shown, only logged (`src/services/operationFailure.js`).

## App title bar

App page title bars all use the shared `PageHeader` (`src/components/PageHeader.js`); pages do not build their own. PC is out of scope and keeps its existing layouts.

```js
const back = usePageBack(); // src/hooks/usePageBack.js
<PageHeader onBack={back} title={deviceName} action={<IconButton>...</IconButton>} />;
```

- `title`: right after the back arrow, for a plain text title. A string renders as h3 and also goes back on tap.
- `centerTitle`: centered between the arrow and the right buttons, for a title that contains a number such as a count, or that can be edited.
- For an element such as `EditableText`, use `pageHeaderTitleStyle`.
- `action`: right side buttons.
- Pages with their own header set `appHeader: true` on their route in `src/routes/manifest.js` (this hides the shared back bar `AppTopBar`).
- In the App the document never scrolls; pages scroll inside `AppFrame` (`src/App.js`). The WebView moves even fixed elements while the document scrolls, so do not rely on `window` scrolling.
