import { ACTION_TYPES } from '@constants/messageConstants';
import { sendOnce, sendWrite, useWebSocket } from '@hooks/useWebSocket.ts';
import { inBackground, untilAborted, useCallbacks } from '@hooks/useCallbacks.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createEventRecordingRequests } from '../utils/eventRecordingRequests';
import { localFailure } from '@/services/operationFailure';

/**
 * Face3 设备二维码绑定。
 *
 * 走的是与设备取码同一条 WebSocket 路由 visionDeviceControl（云端函数同名；回包和云端主动推送都用这个名字），
 * 靠 op 区分两端：
 *
 *     op: 'issue'    设备侧调用，签发一张券        —— 手机不会用到
 *     op: 'wake'     本 hook 调用，唤醒设备开始推流（云端下发给设备的 action 为 face3Wake）
 *     op: 'viewer'   本 hook 调用，按 mode 取观看端凭证（KVS 临时凭证 / LiveKit token）
 *     op: 'aiSession' 启动（云端同时唤醒设备）、查询或停止设备的共享 AI 会话；status 同时订阅该设备的会话状态
 *     op: 'aiSessionState' 云端推送：订阅过的设备 AI 会话阶段变化（data: { deviceId, session }）
 *     op: 'aiChatHistory' 文字代聊的历史（AI 会话里的对话文字），按页读
 *
 * 刻意不在消息体里带 subUUID：云端从 face3_ws_connections[connectionId]
 * 取当前登录用户，请求体里报什么都不作数。这样"我是谁"由已鉴权的连接决定，
 * 前端改不动，也就没法替别人绑设备。
 *
 * Face3 设备列表不在这里：随公司设备列表（biz3ManageDevice getCompanyDevice）返回，
 * 由 face3Context 按机型 sesame_face_3 筛出（原 op:'list' 已去掉）。
 */
const WATCHED = new Set([
  'settingsGet',
  'aiPromptGet',
  'eventRecList',
  'welcomeVidList',
  'welcomeVidShop',
  'welcomeVidItems',
  'welcomeVidWorkList',
]);

const useFace3 = () => {
  const [face3StreamStates, setFace3StreamStates] = useState({});
  /* 设备上报 streamState 时附带的原因（如 stopped 的 "doorbell" = 门铃挂断）。
     与 face3StreamStates 分开存，不改变后者的取值形态。 */
  const [face3StreamReasons, setFace3StreamReasons] = useState({});
  /* 实时画面的唤醒 / 取凭证在等的回调，按 `<op>:<设备编号>` 存：同时看几台时各等各的回包，
     不能按 op 先发先得（useCallbacks 的配对方式）。 */
  const liveCallbacks = useRef({});
  const registerCallback = useCallback((callbackKey, cb) => {
    if (typeof cb !== 'function') return;
    liveCallbacks.current[callbackKey] = [...(liveCallbacks.current[callbackKey] || []), cb];
  }, []);
  const invokeCallbacks = useCallback((callbackKey, message) => {
    const callbacks = liveCallbacks.current[callbackKey];
    delete liveCallbacks.current[callbackKey];
    callbacks?.forEach((cb) => cb(message));
  }, []);

  const recordingRequests = useRef(null);
  if (!recordingRequests.current) {
    recordingRequests.current = createEventRecordingRequests(
      { once: sendOnce, write: sendWrite },
      ACTION_TYPES.VISION_DEVICE_CONTROL
    );
  }
  useEffect(() => () => recordingRequests.current.dispose(), []);
  /**
   * 常駐讀取（hooks/useCallbacks 的 read）：畫面上常駐顯示的資料（WATCHED 的那幾個 op）用它，不帶 requestId。
   *   一台門鈴的：settingsGet（這台的設定）、aiPromptGet（接待設定）、eventRecList（錄影清單最新的一頁，fields 給 { limit }）、
   *   welcomeVidList（這台能選的片庫的第一頁）；不分門鈴的：welcomeVidShop（貨架的第一頁）、welcomeVidItems、welcomeVidWorkList（作品的第一頁）。
   * 雲端（visionDeviceControl）把這一筆記成訂閱：別的畫面改了、門鈴自己改了、有了新錄影、作品審核完了，雲端重跑同一個請求，把整份新回包推過來。
   * watchRead(op, fields, listener)：listener 收到每一個回包（自己這一次的、之後推送的；成功或失敗），
   *   照最後收到的那一個顯示就對。回傳 release()，畫面不看了一定要呼叫。
   * 內容相同的讀取不管幾個畫面在看（清單上的畫面框、詳情頁的幾個設定列都要 settingsGet），雲端只有一筆：
   *   後來的 listener 直接拿到已經讀到的那一個回包；最後一個 release 之後才放掉。上一個回包是失敗時，新來的 listener 會再讀一次。
   * 失敗的提示由各畫面自己決定（已經有內容的照舊顯示、不提示），所以用背景請求發。
   * watchFace3(op, deviceUUID, fields, listener)：一台門鈴的那幾種。
   * standing(op, fields, apply, signal)：元件層的用法（和 api/useIrWork 的 standing 相同）：signal 中止（元件卸載、重新讀取）就放掉。
   */
  const { read, settleReply } = useCallbacks();
  const watches = useRef(new Map()); // 請求的內容（op 與各欄位）→ { message, listeners, reply, release }
  const watchRead = useCallback(
    (op, fields, listener) => {
      const key = JSON.stringify({ op, ...fields });
      const start = (watch) => {
        watch.release?.();
        watch.reply = null;
        watch.message = { action: ACTION_TYPES.VISION_DEVICE_CONTROL, op, ...fields };
        const deliver = (reply) => {
          watch.reply = reply;
          [...watch.listeners].forEach((each) => each(reply));
        };
        watch.release = inBackground(() => read(watch.message, deliver, undefined, true));
      };
      let watch = watches.current.get(key);
      if (!watch) {
        watch = { listeners: new Set([listener]) };
        watches.current.set(key, watch);
        start(watch);
      } else {
        watch.listeners.add(listener);
        if (watch.reply?.success) listener(watch.reply);
        else if (watch.reply) start(watch);
      }
      return () => {
        watch.listeners.delete(listener);
        if (watch.listeners.size || watches.current.get(key) !== watch) return;
        watches.current.delete(key);
        watch.release();
      };
    },
    [read]
  );
  const watchFace3 = useCallback(
    (op, deviceUUID, fields, listener) => watchRead(op, { deviceId: deviceUUID.toUpperCase(), ...fields }, listener),
    [watchRead]
  );
  const standing = useCallback(
    (op, fields, apply, signal) => {
      if (signal.aborted) return;
      signal.addEventListener('abort', watchRead(op, fields, untilAborted(apply, signal, `api/useFace3.${op}`)), {
        once: true,
      });
    },
    [watchRead]
  );

  const listFace3Recordings = useCallback(
    (deviceUUID, { before, limit = 30, signal } = {}) =>
      // 只問一次：往下接的舊頁，接在常駐的最新一頁（watchFace3）後面；帶編號的雲端不留訂閱
      recordingRequests.current.once(
        'eventRecList',
        {
          deviceId: deviceUUID.toUpperCase(),
          ...(before ? { before } : {}),
          limit,
        },
        signal
      ),
    []
  );
  const playFace3Recording = useCallback(
    (deviceUUID, recId, signal) =>
      // 只問一次：回的是當場簽的短時效播放位址
      recordingRequests.current.once('eventRecPlay', { deviceId: deviceUUID.toUpperCase(), recId }, signal),
    []
  );
  /** 删一段录像（云端记录和 S3 文件）。只有拥有者 / 管理员能删，访客回 no_permission。 */
  const deleteFace3Recording = useCallback(
    (deviceUUID, recId, signal) =>
      recordingRequests.current.write('eventRecDelete', { deviceId: deviceUUID.toUpperCase(), recId }, signal),
    []
  );

  /**
   * 这台设备的设置（visionDeviceControl，一台一份）：高级功能的开关和识别成功视频的选择。
   * 只有绑过这台设备的人能查；保存另要拥有者 / 管理员，访客回 no_permission。
   * op:settingsGet 一次读全（用 watchFace3 读，见上）：{ canEdit, pro, aiReception, textChat, welcomeVid, welcomeVidOff, defaultVid, item, voice, voiceAt }（item 为当前那个视频）。
   * op:premiumSet 存高级功能的开关，传要改的那几项 { pro?, aiReception?, textChat? }；
   * op:welcomeVidSet 存视频的选择、关闭，传要改的那几项 { welcomeVid?, welcomeVidOff? }；门口 AI 的数字人用当前选的视频做形象。
   *
   * 识别成功视频：welcomeVid 是视频 id（S3 上的 UUID），defaultVid 是默认那个（= 固件出厂内置的那段），
   * 没选过时当前选择就是它。List 分页（默认那个排第一，其余按上传顺序），cursor 传上一页的 nextCursor，
   * 每项 { welcomeVid, name, desc, preview, poster }，name / desc 按语言（ja / en / zh-CN / zh-TW），
   * preview / poster 是 1 小时有效的地址；保存后，门铃下次开机联网时自己同步（选默认就回到内置，选别的就下载替换）。
   * 收费的视频（在扩展市场里买，见 useMarket）没买的账号在 List 里没有。op:welcomeVidShop 是扩展市场的货架：
   * 不分设备，整个片库都给，每项多带 priceJpy（0 = 免费）和 owned（免费或已买）；带 source:'community' 时列用户上架的作品
   * （新上架的在前，每项另带 mine）；每项的 official 标出官方动画，author 是用户作品作者的账号名。op:welcomeVidItems 按 id 取几项（购买记录页）。
   *
   * 用户自己做的动画（作品）：op:welcomeVidWorkCreate 登记并拿上传地址（S3 表单上传，≤10MB）→ 传完 op:welcomeVidWorkSubmit
   * 开始转码和 AI 审核 → op:welcomeVidWorkList 看结果。每件 { workId, status, failCode, review, name, desc, seconds,
   * listed, priceJpy, sold, preview, poster }，status：uploading / processing / approved / rejected / failed。
   * 审核通过的可以用到门铃（workId 就是 welcomeVid）、上架到市场（op:welcomeVidWorkShelf；定价见 useMarket）、
   * 改名称和简介（op:welcomeVidWorkEdit { workId, name, desc, lang } → { work }；只重新审文字，没通过回 rejected，作品不变）。
   */
  const setFace3Premium = useCallback(
    (deviceUUID, patch, signal) =>
      recordingRequests.current.write('premiumSet', { deviceId: deviceUUID.toUpperCase(), ...patch }, signal),
    []
  );
  const setFace3WelcomeVid = useCallback(
    (deviceUUID, patch, signal) =>
      recordingRequests.current.write('welcomeVidSet', { deviceId: deviceUUID.toUpperCase(), ...patch }, signal),
    []
  );
  /**
   * 接待設定以每台門鈴為單位。aiPromptGet（用 watchFace3 讀）回傳 canEdit、instructions、greeting 和 maxBytes，僅可編輯者收到 editVersion。
   * aiPromptSet 帶回編輯時讀到的 editVersion。雲端若已更新則回 memo_conflict，成功時回傳新版本。
   */
  const setFace3AiPrompt = useCallback(
    (deviceUUID, { instructions, greeting, editVersion }, signal) =>
      recordingRequests.current.write(
        'aiPromptSet',
        { deviceId: deviceUUID.toUpperCase(), instructions, greeting, editVersion },
        signal
      ),
    []
  );
  /**
   * 门铃说话的音色（visionDeviceControl 的 device/voice.mjs）：voice 是 male / female（自带的）或 own（自己录的一段），voiceAt 是录音的时刻，没有录音为 null。
   * 现在的由 settingsGet 一起读到，下面除了 uploadFace3Voice 都回改完的 { voice, voiceAt }。
   * 录音：uploadFace3Voice 拿 { at, upload }（S3 表单）→ postUpload 传 WAV → finishFace3Voice 带着 at 和录音里念的话 text，从此用这段，以前录的删掉；
   * 文字和录音差太多的不收，message 是 text_mismatch。
   */
  const setFace3Voice = useCallback(
    (deviceUUID, voice) => recordingRequests.current.write('voiceSet', { deviceId: deviceUUID.toUpperCase(), voice }),
    []
  );
  const uploadFace3Voice = useCallback(
    (deviceUUID) => recordingRequests.current.write('voiceUpload', { deviceId: deviceUUID.toUpperCase() }),
    []
  );
  const finishFace3Voice = useCallback(
    (deviceUUID, { at, text }) =>
      recordingRequests.current.write('voiceDone', { deviceId: deviceUUID.toUpperCase(), at, text }),
    []
  );
  /* 片庫、貨架、作品的第一頁（不帶 cursor）與 welcomeVidItems 是常駐讀取：回包與之後資料變了雲端推來的回包都交給 apply。
     後面各頁只問一次，接在第一頁後面；第一頁變了，畫面跟著把後面各頁重新取。 */
  const listFace3WelcomeVids = useCallback(
    (deviceUUID, limit, apply, signal) =>
      standing('welcomeVidList', { deviceId: deviceUUID.toUpperCase(), limit }, apply, signal),
    [standing]
  );
  const listFace3WelcomeVidsMore = useCallback(
    (deviceUUID, cursor, limit, signal) =>
      // 只問一次：往下接的頁，接在常駐的第一頁後面（雲端對帶 cursor 的宣告了 once()）
      recordingRequests.current.once('welcomeVidList', { deviceId: deviceUUID.toUpperCase(), cursor, limit }, signal),
    []
  );

  const listFace3Shop = useCallback(
    (source, limit, apply, signal) =>
      standing('welcomeVidShop', { ...(source ? { source } : {}), limit }, apply, signal),
    [standing]
  );
  const listFace3ShopMore = useCallback(
    (source, cursor, limit, signal) =>
      // 只問一次：往下接的頁，接在常駐的第一頁後面（雲端對帶 cursor 的宣告了 once()）
      recordingRequests.current.once('welcomeVidShop', { ...(source ? { source } : {}), cursor, limit }, signal),
    []
  );
  const getFace3Items = useCallback(
    (ids, apply, signal) => standing('welcomeVidItems', { ids }, apply, signal),
    [standing]
  );
  const createFace3Work = useCallback((draft) => recordingRequests.current.write('welcomeVidWorkCreate', draft), []);
  const submitFace3Work = useCallback(
    (workId) => recordingRequests.current.write('welcomeVidWorkSubmit', { workId }),
    []
  );
  const replaceFace3Work = useCallback(
    (workId, size) => recordingRequests.current.write('welcomeVidWorkReplace', { workId, size }),
    []
  );
  const listFace3Works = useCallback(
    (apply, signal, official) => standing('welcomeVidWorkList', official ? { official: true } : {}, apply, signal),
    [standing]
  );
  const listFace3WorksOnce = useCallback(
    (signal, { official, cursor } = {}) =>
      // 只問一次：往下接的頁（接在常駐的第一頁後面，雲端對帶 cursor 的宣告了 once()）；按「+」時問一次還能不能傳；等轉碼結果時隔幾秒問一次（逾時是雲端照時間算的，資料表沒有變更，等不到推送）
      recordingRequests.current.once(
        'welcomeVidWorkList',
        { ...(official ? { official: true } : {}), ...(cursor ? { cursor } : {}) },
        signal
      ),
    []
  );
  const editFace3Work = useCallback(
    (workId, fields) => recordingRequests.current.write('welcomeVidWorkEdit', { workId, ...fields }),
    []
  );
  const deleteFace3Work = useCallback(
    (workId) => recordingRequests.current.write('welcomeVidWorkDelete', { workId }),
    []
  );
  const shelfFace3Work = useCallback(
    (workId, listed) => recordingRequests.current.write('welcomeVidWorkShelf', { workId, listed }),
    []
  );

  /* AI 会话状态推送的监听者，由 useFace3AiSession 注册。 */
  const aiSessionListeners = useRef(new Set());
  const onAiSessionState = useCallback((listener) => {
    aiSessionListeners.current.add(listener);
    return () => aiSessionListeners.current.delete(listener);
  }, []);

  /* Biz 远程触发门铃 OTA（Face3#22）：门铃须醒着（WS 连着），回 200 只代表命令已送达门铃；
   * device_asleep / no_permission / not_bound 由调用方提示。 */
  const requestFace3Ota = useCallback(
    (deviceUUID, signal) => recordingRequests.current.write('otaStart', { deviceId: deviceUUID.toUpperCase() }, signal),
    []
  );

  const requestAiSession = useCallback((deviceId, operation, fields, signal) => {
    // start 由云端同时唤醒设备，和 wake 一样先清掉上一次的推流状态
    if (operation === 'start') setFace3StreamStates((states) => ({ ...states, [deviceId]: null }));
    return recordingRequests.current.write('aiSession', { deviceId, operation, ...fields }, signal, 'clientRequestId');
  }, []);

  /**
   * 文字代聊的历史（visionDeviceControl op:aiChatHistory）：AI 会话里访客、AI、主人代说的对话文字，云端落库。
   * 回最近的一页 { messages（按时间正序）, next }，before 传上一页的 next 往前翻，next 为 null 表示没有更早的了。
   * 只有绑过这台设备的人能查。
   */
  const listFace3AiChat = useCallback(
    (deviceUUID, { before, limit = 50, signal } = {}) =>
      // 只問一次（Live: todo）：雲端的 visionDeviceControl 是同步呼叫 ai_analysis_control 取對話，ai_analysis_control 還沒有標 Live: on，這個請求跟不進去、留不了訂閱（對話所在的表 face3-ai-control-dev 已經接了變更通知）；通話中的新句子由房間直接送來，通話開始、結束時畫面重讀
      recordingRequests.current.once(
        'aiChatHistory',
        { deviceId: deviceUUID.toUpperCase(), ...(before ? { before } : {}), limit },
        signal
      ),
    []
  );

  const wakeFace3ForAi = useCallback((deviceId, signal) => {
    setFace3StreamStates((states) => ({ ...states, [deviceId]: null }));
    return recordingRequests.current.write('wake', { deviceId }, signal);
  }, []);

  /**
   * 唤醒、取观看凭证这类请求只在连接可用时发送（sent 是 sendWrite / sendOnce(messageData, false) 的结果），不进断线队列：
   * 页面关掉后才重连补发，会把设备白白唤醒一次。断线时立即回调一条本地的失败回包（code: offline）。
   */
  const sendWithoutQueue = useCallback(
    (sent, messageData, callbackKey, cb) => {
      sent.then(
        () => registerCallback(callbackKey, cb),
        (error) => cb?.({ ...localFailure(messageData, 'offline'), message: error?.message })
      );
    },
    [registerCallback]
  );

  /**
   * 唤醒一台设备去起 WebRTC 推流。
   *
   * 设备平时是断电休眠的（省电，靠 6629 的雷达唤醒），WiFi 模块的 WebSocket
   * 一直挂着。云端把 face3Wake 推给模块，模块负责给 T32 上电，等它起来再把
   * 这条补发过去。所以"发送成功"只代表命令递到了模块，画面还要等设备启动。
   *
   * 鉴权在云端做：只有绑过这台设备的人才能唤醒它，请求体里报什么都不作数。
   *
   * @param {string} deviceUUID 设备编号
   * @param {Function} cb     回调，收到 {success, code, message, data}
   */
  const wakeFace3Device = useCallback(
    (deviceUUID, cb) => {
      if (!deviceUUID) return;
      setFace3StreamStates((states) => ({ ...states, [deviceUUID]: null }));
      const messageData = {
        action: ACTION_TYPES.VISION_DEVICE_CONTROL,
        op: 'wake',
        deviceId: deviceUUID,
      };
      sendWithoutQueue(sendWrite(messageData, false), messageData, `${messageData.op}:${deviceUUID}`, cb);
    },
    [sendWithoutQueue]
  );

  /**
   * 取一台设备的观看端凭证（visionDeviceControl op:"viewer"）。mode 是想要的协议，云端按它签凭证，
   * 响应 data.mode 是实际签的那种（要 LiveKit 但签不出时云端退回 KVS），按它选 SDK：
   *
   *   'kvs'      KVS 直连：AssumeRole 签一组**只能连这一个频道**的临时凭证（15 分钟），
   *              连同频道 ARN 和 ICE 服务器。频道尚未创建时云端回 channel_not_ready。
   *   'livekit'  LiveKit 房间 token（多人观看 / 多方通话 / AI 分析）。
   *
   * 先决条件：设备得先被唤醒。只在连接可用时发，鉴权在云端（必须绑过这台设备）。
   *
   * @param {string} deviceUUID
   * @param {'kvs'|'livekit'} mode
   * @param {Function} cb 回调，收到 {success, code, message, data}
   */
  const viewFace3Device = useCallback(
    (deviceUUID, mode, cb) => {
      if (!deviceUUID) return;
      const messageData = {
        action: ACTION_TYPES.VISION_DEVICE_CONTROL,
        op: 'viewer',
        deviceId: deviceUUID,
        mode,
      };
      // 只問一次：回的是當場簽的觀看憑證（15 分鐘有效）
      sendWithoutQueue(sendOnce(messageData, false), messageData, `${messageData.op}:${deviceUUID}`, cb);
    },
    [sendWithoutQueue]
  );

  const handleFace3Response = useCallback(
    (message) => {
      recordingRequests.current.handle(message);
      /* 常駐讀取的回包與推送（不帶 requestId）交給請求層，由它找到 watchRead 的那一筆 */
      if (message.requestId === undefined && WATCHED.has(message.op))
        settleReply(message, `api/useFace3.${message.op}`);
      const callbackDeviceId = message.data?.deviceId;
      /* AI 开关的唤醒带 requestId，由 recordingRequests 按请求对回包；不再分发给按 wake:<deviceId>
         等回包的实时画面回调，免得把别人的唤醒结果当成自己的。 */
      if (message.op !== 'wake' || !Number.isSafeInteger(message.requestId)) {
        invokeCallbacks(`${message.op}:${callbackDeviceId}`, message);
      }
      switch (message.action) {
        case ACTION_TYPES.VISION_DEVICE_CONTROL:
          switch (message.op) {
            case 'streamState':
              if (message.data?.deviceId) {
                // 先写 reason 再写 state：两次更新即使没被合并，state 变化那次渲染也能读到本次 reason。
                setFace3StreamReasons((reasons) => ({
                  ...reasons,
                  [message.data.deviceId]: message.data.reason ?? null,
                }));
                setFace3StreamStates((states) => ({
                  ...states,
                  [message.data.deviceId]: message.data.state,
                }));
              }
              break;
            case 'aiSessionState':
              if (message.data?.deviceId) aiSessionListeners.current.forEach((listener) => listener(message.data));
              break;
            default:
              break;
          }
          break;
        default:
          break;
      }
    },
    [invokeCallbacks, settleReply]
  );

  useWebSocket(ACTION_TYPES.VISION_DEVICE_CONTROL, handleFace3Response);

  return {
    face3StreamStates,
    face3StreamReasons,
    watchFace3,
    listFace3Recordings,
    playFace3Recording,
    deleteFace3Recording,
    setFace3Premium,
    listFace3WelcomeVids,
    listFace3WelcomeVidsMore,
    listFace3Shop,
    listFace3ShopMore,
    getFace3Items,
    createFace3Work,
    replaceFace3Work,
    submitFace3Work,
    listFace3Works,
    listFace3WorksOnce,
    editFace3Work,
    deleteFace3Work,
    shelfFace3Work,
    setFace3WelcomeVid,
    setFace3AiPrompt,
    setFace3Voice,
    uploadFace3Voice,
    finishFace3Voice,
    wakeFace3Device,
    wakeFace3ForAi,
    requestAiSession,
    onAiSessionState,
    listFace3AiChat,
    requestFace3Ota,
    viewFace3Device,
  };
};

export default useFace3;
