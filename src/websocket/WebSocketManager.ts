// websocket/WebSocketManager.ts
import { WS_HEARTBEAT_INTERVAL_MS, ACTION_TYPES } from '@constants/messageConstants';
import { envConfig } from '../env_config';
import i18n from '@/i18n';
import { appUpdateEnabled } from '@/services/appBuildVersion';
import { reportFailure } from '@/services/operationFailure';
import { tokenSubject } from '@/services/appSession';
import { unwrapLive } from './liveEnvelope';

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
  private connectionFailureCallback: ((_token: string) => Promise<void>) | null = null;
  private readonly MAX_RETRIES_BEFORE_TOKEN_CHECK = 3;
  private viewOnlyDevice = '';
  private currentStatus: WS_STATUS = WS_STATUS.DISCONNECTED;
  private statusListeners: Set<(_status: WS_STATUS) => void> = new Set();
  private connectionIdListeners: Set<(_connectionId: string) => void> = new Set();
  private socketLostListeners: Set<(_signedOut: boolean) => void> = new Set();
  /** 雲端推送（liveEnvelope）各請求已套用到第幾次重跑；編號屬於一條連線，連線沒了就清掉。 */
  private liveRuns = new Map<string, number>();

  private constructor() {
    window.addEventListener('offline', () => {
      console.log('【WS】网络断开');
      this.updateStatus(WS_STATUS.DISCONNECTED);
    });

    window.addEventListener('online', () => {
      console.log('【WS】网络恢复');
      this.wakeUpConnection();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        console.log('【WS】页面可见，检查连接状态');
        this.wakeUpConnection();
      } else {
        this.lastActiveTime = Date.now();
      }
    });

    this.startSleepDetector();

    this.subscribe(ACTION_TYPES.BIZ3_KEEP_ALIVE, (response: any) => {
      const newConnectionId = response.connectionId;
      const isRealChange = this.connectionId !== '' && this.connectionId !== newConnectionId;
      if (isRealChange) {
        this.updateConnectionId(newConnectionId);
      } else if (this.connectionId === '') {
        this.connectionId = newConnectionId;
      }
      console.log('【WS】当前连接ID:', this.connectionId);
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
    this.socketLostListeners.forEach((listener) => listener(signedOut));
  }

  private updateConnectionId(newConnectionId: string) {
    this.connectionId = newConnectionId;
    console.log('【WS】连接ID已更新:', newConnectionId);
    this.connectionIdListeners.forEach((listener) => listener(newConnectionId));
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

  public wakeUpConnection() {
    if (this.ws?.readyState === WebSocket.CONNECTING) return;
    this.updateStatus(WS_STATUS.CONNECTING);
    const idleTime = Date.now() - this.lastActiveTime;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || idleTime > this.maxIdleTimeInterval) {
      console.log(`【WS】检测到长时间不活跃(${Math.floor(idleTime / 1000)}秒)或连接断开，尝试重连`);
      this.reconnect();
    } else {
      console.log('【WS】唤醒检查：状态为OPEN，发送主动探测包验证链路有效性');
      this.triggerHeartbeatCheck();
    }
  }

  private startSleepDetector() {
    if (this.sleepDetectorTimer) clearInterval(this.sleepDetectorTimer);
    this.lastTickTime = Date.now();
    this.sleepDetectorTimer = setInterval(() => {
      const now = Date.now();
      if (now - this.lastTickTime > this.SLEEP_THRESHOLD) {
        console.log(`【WS】检测到系统从休眠中唤醒 (停顿了 ${now - this.lastTickTime}ms)`);
        this.wakeUpConnection();
      }
      this.lastTickTime = now;
    }, this.SLEEP_CHECK_INTERVAL);
  }

  public connect(token: string) {
    if (!token) {
      console.error('【WS】无效的 token');
      return;
    }
    if (this.authenticatedToken === token && this.ws?.readyState === WebSocket.CONNECTING) return;
    if (this.authenticatedToken === token && this.ws?.readyState === WebSocket.OPEN) {
      this.wakeUpConnection();
      return;
    }
    if (this.ws) {
      this.closeConnection();
    }
    this.setAuthenticatedToken(token);
    this.retryCount = 0;
    this.initWebSocket(token);
  }

  /** @param discardQueue 登出时传 true，丢弃断线期间排队未发的消息 */
  public closeConnection(discardQueue = false) {
    if (discardQueue) this.messageQueue = [];
    this.clearAllTimers();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
        this.ws.close();
      }
      this.socketLost(discardQueue);
    }
    this.ws = null;
    this.setAuthenticatedToken('');
    this.updateStatus(WS_STATUS.DISCONNECTED);
  }

  public setConnectionFailureCallback(callback: (_token: string) => Promise<void>) {
    this.connectionFailureCallback = callback;
  }

  private reconnect() {
    if (!this.authenticatedToken) return;
    if (!this.checkNetworkStatus()) {
      console.log('【WS】当前无网络，取消主动重连，等待网络恢复');
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      console.log('【WS】正在连接中，忽略重复的重连请求');
      return;
    }
    console.log('【WS】主动执行重连...');
    this.clearAllTimers();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
      this.socketLost();
    }
    this.retryCount = 0;
    this.initWebSocket(this.authenticatedToken);
  }

  // 被动退避重连 (用于异常断开)
  private async handleReconnect() {
    if (!this.authenticatedToken) {
      console.log('【WS】无 token，不进行重连');
      return;
    }
    if (!this.checkNetworkStatus()) {
      console.log('【WS】当前无网络，暂停退避重连机制，等待网络恢复');
      return;
    }
    if (this.reconnectTimer) {
      console.log('【WS】已有重连任务在等待，忽略重复退避');
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }
    let delay = this.minReconnectionDelay * Math.pow(1.5, this.retryCount);
    delay = Math.min(delay, this.maxReconnectionDelay);
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      console.log(`【WS】尝试重连... (次数:${this.retryCount + 1}) 延迟:${Math.floor(delay)}ms`);
      this.retryCount++;
      // 重試多次還連不上就問憑證是不是到期了，之後每次重試前都問：憑證暫時換不到時，網路一回來就能換到
      if (this.retryCount >= this.MAX_RETRIES_BEFORE_TOKEN_CHECK && this.connectionFailureCallback) {
        console.log('【WS】重试多次失败，检查 token');
        const token = this.authenticatedToken;
        const socket = this.ws;
        await this.connectionFailureCallback(token);
        // 等待期間連線已被別人接手（換了憑證重連、主動重連、或已登出）：這次重試作廢
        if (token !== this.authenticatedToken || socket !== this.ws) return;
      }
      this.initWebSocket(this.authenticatedToken);
    }, delay);
  }

  private checkNetworkStatus(): boolean {
    return navigator.onLine;
  }

  private initWebSocket(token: string) {
    if (!token) return;
    try {
      this.updateStatus(WS_STATUS.CONNECTING);
      const releaseSubscription = appUpdateEnabled
        ? `&appReleaseOrigin=${encodeURIComponent(window.location.origin)}`
        : '';
      const wsUrl = `${envConfig.getConfigAwsUrl()}?token=${encodeURIComponent(token)}&lang=${i18n.language}${releaseSubscription}`;
      if (!wsUrl) throw new Error('WebSocket URL未配置');
      if (this.ws) {
        this.ws.onclose = null;
        this.ws.close();
        this.socketLost();
      }
      this.ws = new WebSocket(wsUrl);
      if (this.connectionTimeoutTimer) clearTimeout(this.connectionTimeoutTimer);
      this.connectionTimeoutTimer = setTimeout(() => {
        if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
          console.log('【WS】连接超时未就绪，主动关闭并重连');
          this.ws.close();
        }
      }, this.connectionTimeout);
      this.setupWebSocketHandlers();
    } catch (error: any) {
      // 不打 message：建连地址带着令牌。
      console.error('【WS】WebSocket初始化失败', error?.name, error?.status ?? '');
      this.updateStatus(WS_STATUS.DISCONNECTED);
      this.handleReconnect();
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
      } catch (e) {
        reportFailure('websocket.parse', e);
        return;
      }
      if (message.action === ACTION_TYPES.BIZ3_LIVE) {
        message = unwrapLive(this.liveRuns, message);
        if (!message) return;
      }
      if (message.action !== 'biz3AppOperations' && message.op !== 'eventRecPlay')
        console.log(`【WS 收到消息⬇${new Date().toLocaleString()}】`, message.action, logMessage(message));
      this.lastActiveTime = Date.now();
      this.notifySubscribers(message);
    };
    socket.onclose = (event) => {
      if (socket !== this.ws) return;
      this.updateStatus(WS_STATUS.DISCONNECTED);
      this.socketLost();
      console.log('【WS】WebSocket连接关闭', event.code, new Date().toLocaleString());
      this.clearAllTimers();
      this.handleReconnect();
    };
    socket.onerror = () => {
      if (socket !== this.ws) return;
      console.error('【WS】WebSocket错误');
    };
  }

  // ---- 心跳防假死机制 ----
  private triggerHeartbeatCheck() {
    this.clearPongTimeout();
    this.sendMessage({ action: ACTION_TYPES.BIZ3_KEEP_ALIVE }).catch(() => {});
    this.pongTimeoutTimer = setTimeout(() => {
      console.log('【WS】心跳超时未响应，判定假死，尝试重连');
      this.reconnect();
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
   * 发不出去就 reject，不悄悄丢掉。断线重连期间默认先排队（allowQueue），连上后按顺序补发。
   * 排队时内容完全相同的消息只留一条；keepDuplicates 为 true（每条都有自己的回调在等）时一条都不合并。
   */
  async sendMessage(message: any, allowQueue = true, keepDuplicates = false) {
    if (this.viewOnlyRefuses(message)) {
      throw Object.assign(new Error(`${message.action} ${message.op ?? ''}`.trim()), { code: 'view_only' });
    }
    if (!this.checkNetworkStatus() || (!allowQueue && this.ws?.readyState !== WebSocket.OPEN)) {
      throw new Error('Connection unavailable. Please try again after reconnecting.');
    }
    if (this.ws?.readyState !== WebSocket.OPEN) {
      const text = JSON.stringify(message);
      const owner = tokenSubject(this.authenticatedToken);
      if (
        keepDuplicates ||
        !this.messageQueue.some((item) => item.owner === owner && JSON.stringify(item.message) === text)
      )
        this.messageQueue.push({ owner, message });
      console.log('【WS】WebSocket未连接，消息已加入队列', message.action, message.op);
      return;
    }
    this.transmit(message);
  }

  /** 把还在排队的消息撤掉：请求已经按超时报了失败，就不能在重连后再补发。 */
  public dropQueued(message: any) {
    this.messageQueue = this.messageQueue.filter((item) => item.message !== message);
  }

  /** 还在排队，而且连上后会发出；其他账号排队的会被丢弃，不算。 */
  public isQueued(message: any) {
    const owner = tokenSubject(this.authenticatedToken);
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
