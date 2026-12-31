// websocket/WebSocketManager.ts
import { WS_HEARTBEAT_INTERVAL_MS, ACTION_TYPES } from '@constants/messageConstants';
import { envConfig } from '../env_config';
import i18n from '@/i18n';
import { appUpdateEnabled } from '@/services/appBuildVersion';
import { reportFailure } from '@/services/operationFailure';
import { tokenSubject } from '@/services/appSession';
import { joinPieces, unwrapLive } from './liveEnvelope';
import { createReadGuard } from '@/services/replySettle';

// 聊天會夾帶短效交接碼，收發及佇列都只記錄操作與關聯編號。
function logMessage(message: any) {
  if (message.action !== ACTION_TYPES.BIZ3_AI_CHAT) return message;
  const { action, op, requestId, data } = message;
  return { action, op, requestId, code: data?.code };
}

// 只能看的裝置（客服的世界地圖開著詳情的那一台，使用者沒有它的鑰匙）開著時送得出去的請求：
// 提到這一台的只有這幾種讀取；裝置指令一律不送。後端有些寫入不核對鑰匙，所以在唯一的出口擋。
const VIEW_ONLY_READS = [
  [ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE, 'getWorldMapDevices'],
  [ACTION_TYPES.BIZ3_GET_DEVICEEMOLOYEEKEYS, 'get'],
  [ACTION_TYPES.BIZ3_GET_DEVICEEMOLOYEEKEYS, 'getLimited'],
  [ACTION_TYPES.BIZ3_GET_DEVICEHISTORY, 'getHistory'],
  [ACTION_TYPES.BIZ3_GET_DEVICEHISTORY, 'getEnv'],
  [ACTION_TYPES.BIZ3_GET_BATTERY_RECORD, 'batch-get'],
  [ACTION_TYPES.BIZ3_MANAGE_DEVICE, 'getDeviceStatus'],
  [ACTION_TYPES.BIZ3_MANAGE_DEVICE, 'getFactoryInfo'],
];
const DEVICE_COMMANDS = [ACTION_TYPES.BIZ3_OPERATE_IOT, ACTION_TYPES.BIZ3_TRIGGER_LOCKER];
// 裝置 ID 在訊息裡有時去掉連字號、有時小寫（指令的 topic）：比對前都去掉連字號、轉小寫。
const compact = (text: string) => text.replace(/-/g, '').toLowerCase();
// 這個頁面可以自己維持連線：頁面看得見。
// 看不見的時候（背景分頁、App 在背景）不自己連線、不自己探測、不通知新連線；有請求在等才連。
const holdsConnection = () => document.visibilityState === 'visible';

// 開發環境（連的是雲端的 dev）才有：雲端記成訂閱的請求沒用 read 送，收到回包時在主控台報錯（見 createReadGuard）。
// 每一個回包都經過這裡，不經 useCallbacks 直接送的請求也查得到。正式環境沒有這一份，回包上也沒有那個標記。
export const readGuard = envConfig.isDev ? createReadGuard() : undefined;

export enum WS_STATUS {
  DISCONNECTED = 0, // 未连接
  CONNECTING = 1, // 连接中
  CONNECTED = 2, // 已连接
}

class WebSocketManager {
  private static instance: WebSocketManager;
  private ws: WebSocket | null = null;
  private subscribers = new Map<string, Set<Function>>();

  // 重连与退避控制
  private reconnectTimer: any = null;
  private connectionTimeoutTimer: any = null;
  private retryCount = 0;
  private readonly minReconnectionDelay = 1000;
  private readonly maxReconnectionDelay = 10000;
  private readonly connectionTimeout = 5000;

  // 心跳与活跃检测
  private heartbeatTimer: any = null;
  private pongTimeoutTimer: any = null;
  private lastActiveTime: number = Date.now();
  private maxIdleTimeInterval: number = 1.5 * WS_HEARTBEAT_INTERVAL_MS;

  private lastTickTime: number = Date.now();
  private sleepDetectorTimer: any = null;
  private readonly SLEEP_CHECK_INTERVAL = 2000;
  private readonly SLEEP_THRESHOLD = 5000;
  // 断线期间的待发消息。owner 记排队时的账号，换账号后不能替新账号补发。
  private messageQueue: { owner: string; message: any }[] = [];
  private authenticatedToken: string = '';
  private accountListeners = new Set<() => void>();
  private connectionId: string = '';
  /** 已經通知過的那條連線；和 connectionId 不同，就是還沒通知的新連線。 */
  private announcedId: string = '';
  /** 第一條連線之前就有請求被拒絕、被放棄，或連線斷過：各處的第一次讀取沒有全部送到，第一條連線也要通知。 */
  private missed = false;
  /** 每次建連都向它要當下的憑證；拿不到（沒登入、暫時換不到）回空字串，原因由它自己報。 */
  private tokenProvider: (() => Promise<string>) | null = null;
  private opening = false;
  private connectSeen = 0;
  private connectAsked = 0;
  private closedCount = 0;
  private viewOnlyDevice = '';
  private currentStatus: WS_STATUS = WS_STATUS.DISCONNECTED;
  private statusListeners: Set<(_status: WS_STATUS) => void> = new Set();
  private connectionIdListeners: Set<(_connectionId: string) => void> = new Set();
  private socketLostListeners: Set<(_signedOut: boolean) => void> = new Set();
  /** 雲端推送（liveEnvelope）各請求已套用到第幾次重跑；編號屬於一條連線，連線沒了就清掉。 */
  private liveRuns = new Map<string, number>();
  /** 切成幾片送來的信封（liveEnvelope 的 joinPieces）還沒收齊的各片；片屬於一條連線，連線沒了就清掉。 */
  private livePieces = new Map<string, string[]>();

  private constructor() {
    window.addEventListener('offline', () => {
      console.log('【WS】网络断开');
      // 網路沒了，這條連線也當成沒了：留著的話，之後的請求會送進一條沒有回覆的連線。
      this.dropSocket();
      this.updateStatus(WS_STATUS.DISCONNECTED);
    });

    window.addEventListener('online', () => {
      console.log('【WS】网络恢复');
      this.maintain();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        console.log('【WS】页面可见，检查连接状态');
        this.lastTickTime = Date.now();
        this.announce();
        this.maintain();
      } else {
        this.lastActiveTime = Date.now();
      }
    });

    this.startSleepDetector();

    this.subscribe(ACTION_TYPES.BIZ3_KEEP_ALIVE, (response: any) => {
      this.connectionId = response.connectionId;
      // 頁面載入後的第一條連線不算新連線：各處剛讀過，請求都排在佇列裡跟著送出了。
      if (!this.missed) this.announcedId ||= this.connectionId;
      console.log('【WS】当前连接ID:', this.connectionId);
      this.announce();
      this.clearPongTimeout();
      this.updateStatus(WS_STATUS.CONNECTED);
    });
  }

  static getInstance() {
    if (!WebSocketManager.instance) {
      WebSocketManager.instance = new WebSocketManager();
    }
    return WebSocketManager.instance;
  }

  private updateStatus(status: WS_STATUS) {
    if (this.currentStatus === status) return;
    this.currentStatus = status;
    this.statusListeners.forEach((listener) => listener(status));
  }

  public onStatusChange(callback: (_status: WS_STATUS) => void) {
    this.statusListeners.add(callback);
    callback(this.currentStatus);
    return () => this.statusListeners.delete(callback);
  }

  /** 连接真的没了（关闭或被换掉）：已经发出去的请求不会再有回包。状态变成「连接中」不算，探测链路时连接还在。 */
  public onSocketLost(callback: (_signedOut: boolean) => void) {
    this.socketLostListeners.add(callback);
    return () => this.socketLostListeners.delete(callback);
  }

  private socketLost(signedOut = false) {
    this.liveRuns.clear();
    this.livePieces.clear();
    this.socketLostListeners.forEach((listener) => listener(signedOut));
  }

  /** 新連線遇上可以自己維持連線的頁面才通知：常駐讀取等「換了連線要重讀」的事只在這時做，每條連線一次。已經沒了、不能用的連線不通知。 */
  private announce() {
    if (!holdsConnection() || !this.usable() || !this.connectionId || this.connectionId === this.announcedId) return;
    this.announcedId = this.connectionId;
    this.connectionIdListeners.forEach((listener) => listener(this.connectionId));
  }

  public onConnectionIdChange(callback: (_connectionId: string) => void) {
    this.connectionIdListeners.add(callback);
    return () => this.connectionIdListeners.delete(callback);
  }

  public getStatus() {
    return this.currentStatus;
  }

  /** 只供页面核对当前连接和已加载资料是否属于同一账号，授权仍由服务端判断。 */
  public getAccountSubject() {
    return tokenSubject(this.authenticatedToken);
  }

  // 离线时登出，连接状态仍是 DISCONNECTED，账号变化不能依赖状态回调。
  public onAccountChange(callback: () => void) {
    this.accountListeners.add(callback);
    return () => this.accountListeners.delete(callback);
  }

  private setAuthenticatedToken(token: string) {
    const previous = this.getAccountSubject();
    this.authenticatedToken = token;
    if (previous !== this.getAccountSubject()) this.accountListeners.forEach((notify) => notify());
  }

  private startSleepDetector() {
    if (this.sleepDetectorTimer) clearInterval(this.sleepDetectorTimer);
    this.lastTickTime = Date.now();
    this.sleepDetectorTimer = setInterval(() => {
      const now = Date.now();
      if (now - this.lastTickTime > this.SLEEP_THRESHOLD) {
        console.log(`【WS】计时器停顿了 ${now - this.lastTickTime}ms`);
        this.maintain();
      }
      this.lastTickTime = now;
    }, this.SLEEP_CHECK_INTERVAL);
  }

  public setTokenProvider(provider: () => Promise<string>) {
    this.tokenProvider = provider;
  }

  /** 連線還能用：開著，而且沒有閒置到可能已經被對端收掉。 */
  private usable() {
    return this.ws?.readyState === WebSocket.OPEN && Date.now() - this.lastActiveTime <= this.maxIdleTimeInterval;
  }

  /** 有人在等連線：頁面可以自己維持連線，或這個帳號有請求在排隊。 */
  private awaited() {
    const owner = this.getAccountSubject();
    return holdsConnection() || this.messageQueue.some((item) => !item.owner || item.owner === owner);
  }

  /** 頁面自己發起的（計時器、網路恢復、退避重試、變成看得見）都走這裡：沒有人在等就不做。 */
  private maintain() {
    if (this.awaited()) this.connect();
  }

  /** 要一條能用的連線：登入、App 回到前景、有請求要送時呼叫，頁面看不見也照做。同時多次呼叫只建一條。 */
  public connect() {
    this.connectAsked++;
    if (this.opening) return;
    this.opening = true;
    this.serve();
  }

  /** 一次只有一輪在建連；這一輪結束前後才來的要求（connectSeen 沒跟上 connectAsked）再跑一輪，不會沒人處理。 */
  private async serve() {
    do await this.open();
    while (this.connectSeen !== this.connectAsked);
    this.opening = false;
  }

  private async open() {
    // 等憑證期間又有人要連線，而這次沒拿到憑證（例如剛換了帳號）：替後來的人再問一次。
    while (this.connectSeen !== this.connectAsked) {
      this.connectSeen = this.connectAsked;
      if (!this.tokenProvider) return;
      if (!this.checkNetworkStatus()) {
        this.missed = true;
        return;
      }
      const closed = this.closedCount;
      const token = await this.tokenProvider();
      if (!token || closed !== this.closedCount) continue;
      // 等憑證期間來的要求，這一條連線一起算
      this.connectSeen = this.connectAsked;
      const sameAccount = !!this.authenticatedToken && tokenSubject(token) === this.getAccountSubject();
      if (sameAccount && this.ws?.readyState === WebSocket.CONNECTING) return;
      if (sameAccount && this.usable()) {
        this.updateStatus(WS_STATUS.CONNECTING);
        this.triggerHeartbeatCheck();
      } else {
        this.initWebSocket(token);
      }
      return;
    }
    this.scheduleReconnect();
  }

  /** @param discardQueue 登出时传 true，丢弃断线期间排队未发的消息 */
  public closeConnection(discardQueue = false) {
    if (discardQueue) this.messageQueue = [];
    this.closedCount++;
    this.dropSocket(discardQueue);
    this.setAuthenticatedToken('');
    this.updateStatus(WS_STATUS.DISCONNECTED);
  }

  private dropSocket(signedOut = false) {
    this.clearAllTimers();
    if (!this.ws) return;
    this.ws.onclose = null;
    this.ws.onerror = null;
    this.ws.close();
    this.ws = null;
    // 連線編號屬於這條連線
    this.connectionId = '';
    this.missed = true;
    this.socketLost(signedOut);
  }

  // 退避重试（连接异常断开、或没拿到凭证）。没有账号（登录页）不重试；到时间没有人在等（页面不能自己维持连接、也没有请求在排队）就不连。
  private scheduleReconnect() {
    if (!this.authenticatedToken || !this.checkNetworkStatus() || this.reconnectTimer) return;
    const delay = Math.min(this.minReconnectionDelay * Math.pow(1.5, this.retryCount), this.maxReconnectionDelay);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.retryCount++;
      this.maintain();
    }, delay);
  }

  private checkNetworkStatus(): boolean {
    return navigator.onLine;
  }

  private initWebSocket(token: string) {
    this.setAuthenticatedToken(token);
    this.dropSocket();
    this.updateStatus(WS_STATUS.CONNECTING);
    try {
      const releaseSubscription = appUpdateEnabled
        ? `&appReleaseOrigin=${encodeURIComponent(window.location.origin)}`
        : '';
      const socket = new WebSocket(
        `${envConfig.getConfigAwsUrl()}?token=${encodeURIComponent(token)}&lang=${i18n.language}${releaseSubscription}`
      );
      this.ws = socket;
      this.connectionTimeoutTimer = setTimeout(() => {
        if (socket.readyState !== WebSocket.OPEN) {
          console.log('【WS】连接超时未就绪，主动关闭并重连');
          socket.close();
        }
      }, this.connectionTimeout);
      this.setupWebSocketHandlers();
    } catch (error: any) {
      // 不打 message：建连地址带着令牌。
      console.error('【WS】WebSocket初始化失败', error?.name, error?.status ?? '');
      this.updateStatus(WS_STATUS.DISCONNECTED);
      this.scheduleReconnect();
    }
  }

  private setupWebSocketHandlers() {
    // 回包不一定带账号。只让当前连接的事件更新状态、分发数据或触发重连。
    const socket = this.ws;
    if (!socket) return;
    socket.onopen = (_event) => {
      if (socket !== this.ws) return;
      this.updateStatus(WS_STATUS.CONNECTED);
      console.log('【WS】WebSocket连接成功', new Date().toLocaleString());
      if (this.connectionTimeoutTimer) {
        clearTimeout(this.connectionTimeoutTimer);
        this.connectionTimeoutTimer = null;
      }
      this.retryCount = 0;
      this.lastActiveTime = Date.now();
      this.startHeartbeat();
      this.processMessageQueue();
    };
    socket.onmessage = (event) => {
      if (socket !== this.ws) return;
      let message;
      try {
        message = JSON.parse(event.data);
        if (message.action === ACTION_TYPES.BIZ3_LIVE_PIECE) message = joinPieces(this.livePieces, message);
      } catch (e) {
        reportFailure('websocket.parse', e);
        return;
      }
      if (!message) return;
      if (message.action === ACTION_TYPES.BIZ3_LIVE) {
        message = unwrapLive(this.liveRuns, message);
        if (!message) return;
      }
      if (message.action !== 'biz3AppOperations' && message.op !== 'eventRecPlay')
        console.log(`【WS 收到消息⬇${new Date().toLocaleString()}】`, message.action, logMessage(message));
      this.lastActiveTime = Date.now();
      const oneShot = readGuard?.missed(message);
      // 用 once / write 送的請求雲端卻記成了訂閱：資料變了雲端會推，畫面不收
      if (oneShot)
        console.error(`【WS】${oneShot} 雲端記成了訂閱：改用 read()；真的只要一次，雲端也要用 once() 宣告並寫明原因`);
      this.notifySubscribers(message);
    };
    socket.onclose = (event) => {
      if (socket !== this.ws) return;
      console.log('【WS】WebSocket连接关闭', event.code, new Date().toLocaleString());
      this.dropSocket();
      this.updateStatus(WS_STATUS.DISCONNECTED);
      this.scheduleReconnect();
    };
    socket.onerror = () => {
      if (socket !== this.ws) return;
      console.error('【WS】WebSocket错误');
    };
  }

  // ---- 心跳防假死机制 ----
  private triggerHeartbeatCheck() {
    this.clearPongTimeout();
    this.transmit({ action: ACTION_TYPES.BIZ3_KEEP_ALIVE });
    this.pongTimeoutTimer = setTimeout(() => {
      console.log('【WS】心跳超时未响应，判定假死');
      this.dropSocket();
      this.updateStatus(WS_STATUS.DISCONNECTED);
      this.maintain();
    }, 3000);
  }

  private clearPongTimeout() {
    if (this.pongTimeoutTimer) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.triggerHeartbeatCheck();
      }
    }, WS_HEARTBEAT_INTERVAL_MS);
    this.triggerHeartbeatCheck();
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.clearPongTimeout();
  }

  private clearAllTimers() {
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectionTimeoutTimer) {
      clearTimeout(this.connectionTimeoutTimer);
      this.connectionTimeoutTimer = null;
    }
  }

  // ---- 消息分发与队列系统 ----
  subscribe(key: string, callback: Function) {
    const callbacks = this.subscribers.get(key) ?? new Set<Function>();
    callbacks.add(callback);
    this.subscribers.set(key, callbacks);
  }

  unsubscribe(key: string, callback: Function) {
    const callbacks = this.subscribers.get(key);
    callbacks?.delete(callback);
    if (callbacks?.size === 0) this.subscribers.delete(key);
  }

  // 一个订阅方处理回包时抛出的异常不影响其他订阅方，也不在这里消失：按操作失败上报。
  private notifySubscribers(message: any) {
    const action = message.action;
    if (this.subscribers.has(action)) {
      this.subscribers.get(action)!.forEach((callback) => {
        try {
          callback(message);
        } catch (error) {
          reportFailure(`websocket.${action}.${message.op ?? ''}`, error);
        }
      });
    } else {
      console.log(`【WS】 No subscriber for action: ${action}`);
    }
  }

  /** 没有得到云端回复的请求（发不出去、超时）以一条失败回包交给订阅方，和云端回的失败走同一条路。 */
  public deliverLocal(reply: any) {
    this.notifySubscribers(reply);
  }

  /** 只能看的裝置：開著時只送得出讀取（VIEW_ONLY_READS）；不給 deviceUUID 就是關掉了。 */
  public setViewOnlyDevice(deviceUUID = '') {
    this.viewOnlyDevice = compact(deviceUUID);
  }

  private viewOnlyRefuses(message: any) {
    if (!this.viewOnlyDevice) return false;
    if (DEVICE_COMMANDS.includes(message.action)) return true;
    return (
      compact(JSON.stringify(message)).includes(this.viewOnlyDevice) &&
      !VIEW_ONLY_READS.some(([action, op]) => message.action === action && message.op === op)
    );
  }

  /**
   * 发不出去就 reject，不悄悄丢掉。连接不能用时发起连接；默认先排队（allowQueue），连上后按顺序补发。
   * 排队时内容完全相同的消息只留一条；keepDuplicates 为 true（每条都有自己的回调在等）时一条都不合并。
   */
  async sendMessage(message: any, allowQueue = true, keepDuplicates = false) {
    if (this.viewOnlyRefuses(message)) {
      throw Object.assign(new Error(`${message.action} ${message.op ?? ''}`.trim()), { code: 'view_only' });
    }
    // 不排隊的指令（開關鎖）只要連線開著就送：閒置多久都不先換連線，換連線會讓這一次失敗。
    const usable = allowQueue ? this.usable() : this.ws?.readyState === WebSocket.OPEN;
    if (!usable) this.connect();
    if (!this.checkNetworkStatus() || (!allowQueue && !usable)) {
      this.missed = true;
      throw new Error('Connection unavailable. Please try again after reconnecting.');
    }
    if (usable) {
      this.transmit(message);
      return;
    }
    const text = JSON.stringify(message);
    const owner = tokenSubject(this.authenticatedToken);
    if (
      keepDuplicates ||
      !this.messageQueue.some((item) => item.owner === owner && JSON.stringify(item.message) === text)
    )
      this.messageQueue.push({ owner, message });
    console.log('【WS】WebSocket未连接，消息已加入队列', message.action, message.op);
  }

  /** 把还在排队的消息撤掉：请求已经按超时报了失败，就不能在重连后再补发。 */
  public dropQueued(message: any) {
    const kept = this.messageQueue.filter((item) => item.message !== message);
    this.missed ||= kept.length !== this.messageQueue.length;
    this.messageQueue = kept;
  }

  /** 还在排队，而且连上后会发出；其他账号排队的会被丢弃，不算。 */
  public isQueued(message: any) {
    const owner = this.getAccountSubject();
    return this.messageQueue.some((item) => item.message === message && (!item.owner || item.owner === owner));
  }

  private transmit(message: any) {
    if (message.action !== 'biz3AppOperations' && message.op !== 'eventRecPlay')
      console.log(`【WS 发送消息⬆${new Date().toLocaleString()}】`, message.action, logMessage(message));
    this.ws!.send(JSON.stringify(message));
  }

  private processMessageQueue() {
    if (this.messageQueue.length > 0) {
      console.log({ '【WS】检查队列消息': JSON.stringify(this.messageQueue.map((item) => logMessage(item.message))) });
    }
    const owner = tokenSubject(this.authenticatedToken);
    while (this.messageQueue.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
      const { owner: queuedOwner, message } = this.messageQueue[0];
      // 登录前排队的（owner 为空）照常发；其他账号排队的直接丢弃。
      if (queuedOwner && queuedOwner !== owner) {
        console.log('【WS】丢弃其他账号排队的消息', message.action, message.op);
      } else {
        this.transmit(message);
      }
      this.messageQueue.shift();
    }
  }
}

export default WebSocketManager.getInstance();
