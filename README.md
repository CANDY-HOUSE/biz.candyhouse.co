# Biz3

[日本語](README.md) | [简体中文](README_zh-CN.md) | [English](README_en.md)

Biz3 は PC 管理画面と Web App の業務画面を提供する React プロジェクトです。Web App は bridge を通じてホストの Bluetooth・OS 機能を利用します。

**Biz は業務ロジック、Web App ホストはネイティブ機能、Bridge は通信を担当します。**

![Architecture](architecture.png)

## 関連リポジトリ

App 画面は Web App ホストの WebView で動作します。

- [SesameSDK_Android_with_DemoApp](https://github.com/CANDY-HOUSE/SesameSDK_Android_with_DemoApp)：Android Web App ホスト
- [SesameSDK_iOS_with_DemoApp](https://github.com/CANDY-HOUSE/SesameSDK_iOS_with_DemoApp)：iOS Web App ホスト

## 開発

Node.js 20（`.nvmrc`）、Yarn 1.x。配信用ビルド：`yarn build`。

```bash
nvm use
yarn install --frozen-lockfile
yarn dev
```

通常のブラウザーは PC モードです。App 画面のプレビュー：`http://localhost:3000/?appHome=1`。BLE・QR スキャン・NFC は Web App ホストで検証します。

PC の表示言語は手動選択（`localStorage.bizLanguage`）> ブラウザー言語 > `ja` の順で決まり、APP は端末の言語に従います（未対応の言語は `en`）。

## 環境

APP の起動ページはページ URL の設定で指定します。ページ URL と Biz のクラウド接続先は独立した設定です。

- [本番](https://biz.candyhouse.co/)

クラウド接続設定は `src/env_config.js` と `src/aws-exports.js` を参照してください。`env_config.js` は既定で production を使用し、`REACT_APP_BIZ_ENV=dev` を設定してビルドした場合のみ開発環境を使用します。ページ URL では切り替わりません。公開リポジトリの `env_config.js` は公開環境に固定されており、この変数を参照しません。ページのドメイン変更時は bridge の信頼元と CORS も合わせて設定します。新ドメインの初回読み込みには通信が必要です。

## 起動とキャッシュ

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

ホストは入口 `/?appHome=1` を一度だけ読み込み、以降の画面遷移は Biz の SPA ルーティングで行います。画面ごとに URL を読み込み直すことはありません。

ホーム画面は bridge 経由でローカルデバイスを先に取得し、ローカルとオンラインのデータを同じ一覧で表示します。オンライン一覧をすべて取得した後に画面を更新し、ホストへ渡してローカルに保存します。完全な鍵では BLE 操作が可能です。クラウド操作、登録、制限付き鍵の署名には通信が必要です。

ゲストは Cognito 匿名資格情報で `POST /web_route` に署名し、セッショントークンを取得してから WebSocket に接続します。

ページキャッシュは Web App ホスト内で Service Worker が利用可能な場合にのみ登録します。実装は `src/services/appPageCache.js` を参照してください。HTTPS または localhost などの安全なコンテキストを使用します。通常の PC ブラウザーや `appHome=1` のみを付けたプレビューでは登録を開始しません。保存対象は公開ページ資源のみで、API 応答・token・鍵は含みません。HTML はネットワーク優先で読み込み、必要な資源の保存後にオフライン入口を更新し、`asset-manifest.json` にない旧バージョンの資源を削除します。オフラインでは保存済みページを利用します。初回利用・ドメイン変更・キャッシュ削除後はオンラインでの読み込みが必要です。

## コード構成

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

Toast は共通の `GSnackbar`（`src/components/SnackBar.js`）に統一し、他の実装は追加しません。`GlobalStateContext` の `setSnackbarValue` を使います。

```js
const { setSnackbarValue } = useContext(GlobalStateContext);
setSnackbarValue({ open: true, msg: t('...') });
```

失敗の通知は `useOperationFailed`（`src/hooks/useFailureToast.js`）で出します。文言は翻訳した文の後ろに、下層（バックエンド・ネイティブ・例外）の原因を括弧でそのまま付けます（`src/services/operationFailure.js` の `failureMessage`）。ネイティブ側は文を作らず、システムの値だけを渡します。

## App のタイトルバー

App のページのタイトルバーは共通の `PageHeader`（`src/components/PageHeader.js`）に統一し、ページごとに作りません。PC は対象外で、既存のレイアウトを変えません。

```js
const back = usePageBack(); // src/hooks/usePageBack.js
<PageHeader onBack={back} title={deviceName} action={<IconButton>...</IconButton>} />;
```

- `title`：戻る矢印のすぐ右。文字だけのタイトルに使います。文字列は h3 で表示され、タップでも戻ります。
- `centerTitle`：矢印と右側ボタンの間の中央。件数などの数字を含むタイトルや、編集できるタイトルに使います。
- `EditableText` などの要素を渡すときは `pageHeaderTitleStyle` を使います。
- `action`：右側のボタン。
- 独自のヘッダーを持つページは `src/routes/manifest.js` のルートに `appHeader: true` を設定します（共通の戻るバー `AppTopBar` が非表示になります）。
- App ではドキュメント自体はスクロールせず、ページは `AppFrame`（`src/App.js`）の中でスクロールします。WebView はドキュメントのスクロール中に fixed 要素ごと動かすため、`window` のスクロールに依存しないでください。
