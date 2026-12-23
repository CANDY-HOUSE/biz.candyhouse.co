import { Room, RoomEvent, RpcError, Track, ConnectionState, DisconnectReason } from 'livekit-client';
import { CAMERA_DEGRADATION_PREFERENCES, startFrameTicker } from './kvsViewer';
import { failureReason } from '@/services/operationFailure';

/**
 * Face3 多人观看 / 多方通话观看端（LiveKit）。
 *
 * 与 kvsViewer.js（KVS 直连）接口完全一致，Face3LiveView 按协议策略二选一（见 ./index.js）：
 *
 *   手机 ──LiveKit 房间 face3-<UUID>──▶ face3_media_bridge ──KVS──▶ 设备
 *
 * 设备只跟 Bridge 连一条，看的人再多设备也只传一份；Bridge 在手机进房时
 * （LiveKit webhook）自动连设备。凭证由 Face3_qr 的 op:"viewer"（mode "livekit"）签发。
 *
 * 房间里的参与者：
 *   bridge:<UUID>  发布门口画面 door-video 和声音 door-audio → 交给 onStream 播放
 *   viewer:<...>   其他手机。只订阅他们的声音（多方通话彼此听得到），不订阅画面，
 *                  省流量；他们的声音用隐藏的 <audio> 播，跟随扬声器开关(setRemoteAudio)
 * 本机开麦/开摄像头都直接发布到房间：Bridge 把所有人的声音混音送门口喇叭，
 * 门口屏幕显示谁由 Bridge 的视频话权决定。
 */

/** 从进房到出门口画面的整体超时：Bridge 连设备要等设备冷启动（约 7~15 秒）。 */
const CONNECT_TIMEOUT_MS = 45000;
/* 已接通后门口画面消失（Bridge 离开房间 / 与 LiveKit 断开）多久判定中断。
   与 kvsViewer 一致，期间提示"正在重连"。LiveKit 自己的断线重连也在这段时间里完成。 */
const DISCONNECT_GRACE_MS = 15000;

/* 门口屏幕是 450x600 竖屏，设备只解 H.264。参数与 kvsViewer 保持一致。 */
const CAMERA_STREAM_FPS = 15;
const CAMERA_MAX_BITRATE_BPS = 256000;
const [KEEP_ALL, KEEP_RESOLUTION] = CAMERA_DEGRADATION_PREFERENCES;

const DOOR_PREFIX = 'bridge:';
const DOOR_AUDIO_WAIT_MS = 1500;
const isDoor = (participant) => Boolean(participant?.identity?.startsWith(DOOR_PREFIX));
/* Bridge 自身的参与者属性：门铃（设备）连接状态 connected / reconnecting / offline。
   Bridge 一发现设备断开就置 reconnecting，重连失败先置 offline 再离开房间。
   有了它，通话中门铃断电不必等画面消失 + 15 秒宽限（原来约 55 秒）才提示。 */
const DOOR_STATE_ATTR = 'face3.door';

/* AI 会话期间 Worker 以 ai:<会话> 在房间里，提供几项只经房间的能力（服务端契约见
   candyhouse-aws ecs/ai-analysis-worker/deploy/fargate/README.md「AI 会话期间的房间接口」）：
     打字代说   RPC face3.ai.say，载荷 {"text"}，数字人按原文说出
     访客转写   文本流 face3.ai.transcript，同一句按 segment 多次推送，final='true' 时定稿
     AI 接管    RPC face3.ai.takeover，载荷 {"on"}，在主人打字和 AI 应答访客之间切换；当前状态在属性 face3.takeover（on / off）
     AI 发言    文本流 face3.ai.reply，AI 自己说的每句话说完（或被打断）后推送一次，按 reply 编号
   Worker 就绪后在自己的参与者属性 face3.features 里声明（say,transcript,reply）；
   没有这个属性就是会话还没就绪，不显示入口。 */
const AI_PREFIX = 'ai:';
const AI_FEATURES_ATTR = 'face3.features';
const AI_SAY_METHOD = 'face3.ai.say';
const AI_TAKEOVER_METHOD = 'face3.ai.takeover';
const AI_TAKEOVER_ATTR = 'face3.takeover';
const AI_TRANSCRIPT_TOPIC = 'face3.ai.transcript';
const AI_REPLY_TOPIC = 'face3.ai.reply';
const AI_ERRORS = new Set(['NOT_READY', 'NOT_ALLOWED', 'INVALID_TEXT', 'BUSY', 'TAKEN_OVER']);
const NO_AI = { say: false, transcript: false, takeover: false };
const isAi = (participant) => Boolean(participant?.identity?.startsWith(AI_PREFIX));
const aiFeaturesOf = (participant) => {
  const list = String(participant?.attributes?.[AI_FEATURES_ATTR] || '')
    .split(',')
    .map((item) => item.trim());
  return {
    say: list.includes('say'),
    transcript: list.includes('transcript'),
    takeover: participant?.attributes?.[AI_TAKEOVER_ATTR] === 'on',
  };
};
/** 请求 AI 的失败：reason 为服务端的错误名（AI_ERRORS）或 'failed'，detail 为底层错误的原文 */
const aiError = (reason, detail) => Object.assign(new Error(reason), { reason, detail });

const logi = (...args) => {
  console.info('[face3LiveKit]', ...args);
};

/**
 * @param {{url: string, token: string, identity?: string}} cfg op:"viewer" 返回的 data（mode "livekit"）
 * @param {object} handlers 同 kvsViewer.js 的 startFace3Viewer，另有（AI 会话期间才会触发）：
 *   onAiChat({ say, transcript, takeover })            房间里 AI 提供的能力、当前由谁应答访客的变化
 *   onTranscript({ segment, text, final, language })   访客说的话（同一 segment 以最新一条为准）
 *   onReply({ id, text, interrupted })                 AI 自己说的一句话（说完或被打断后推送一次）
 * @returns {{ close, setCameraEnabled, setMicrophoneEnabled, setRemoteAudio, aiSay, aiTakeover }}
 */
export function startFace3LiveKitViewer(
  cfg,
  {
    onStream,
    onLocalStream,
    onError,
    onState,
    onEnded,
    onLocalMediaError,
    onLocalMediaState,
    onAiChat,
    onTranscript,
    onReply,
  }
) {
  const { url, token } = cfg || {};
  let closed = false;
  let delivered = false;
  let connectedOnce = false;
  let ended = false;
  let graceTimer = null;
  const doorStream = new MediaStream();
  const peerAudio = new Map(); // track.sid -> HTMLAudioElement
  let peerMuted = true;
  let peerVolume = 1;

  const say = (s) => {
    if (closed) return;
    logi('state', s);
    onState?.(s);
  };

  const room = new Room({
    adaptiveStream: false,
    dynacast: false,
    disconnectOnPageLeave: true,
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  const cleanupRemote = () => {
    peerAudio.forEach((el) => {
      el.pause?.();
      el.srcObject = null;
      el.remove();
    });
    peerAudio.clear();
    doorStream.getTracks().forEach((t) => doorStream.removeTrack(t));
  };

  /* ---- 本地媒体 ---- */

  const media = {
    camera: { generation: 0, state: 'disabled', cleanup: null },
    microphone: { generation: 0, state: 'disabled', cleanup: null },
  };

  const reportLocalMediaError = (kind, error) => {
    if (closed) return;
    const name = error?.name;
    let reason = 'unavailable';
    if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name)) reason = 'permission_denied';
    else if (['NotFoundError', 'DevicesNotFoundError'].includes(name)) reason = 'not_found';
    else if (name === 'TimeoutError') reason = 'timeout';
    else if (!navigator.mediaDevices?.getUserMedia || name === 'NotSupportedError') reason = 'unsupported';
    onLocalMediaError?.({ kind, reason, error });
  };

  const setMediaState = (kind, state) => {
    media[kind].state = state;
    if (!closed) onLocalMediaState?.({ kind, state });
  };

  /* 摄像头：和 kvsViewer 一样经 canvas 转成 450x600 竖屏再发，门口屏不缩放不旋转。 */
  const openCamera = async (active) => {
    const raw = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 600, max: 600 },
        height: { ideal: 450, max: 450 },
        aspectRatio: { ideal: 4 / 3 },
        frameRate: { ideal: 15, max: 15 },
      },
    });
    const stopRaw = () => raw.getTracks().forEach((t) => t.stop());
    if (!active()) {
      stopRaw();
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 450;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');
    if (!ctx || !canvas.captureStream) {
      stopRaw();
      throw new DOMException('Canvas video capture unavailable', 'NotSupportedError');
    }
    const source = document.createElement('video');
    source.muted = true;
    source.playsInline = true;
    source.srcObject = raw;
    await source.play();
    const draw = () => {
      if (!source.videoWidth || !source.videoHeight) return;
      const scale = Math.min(600 / source.videoWidth, 450 / source.videoHeight);
      const width = source.videoWidth * scale;
      const height = source.videoHeight * scale;
      ctx.setTransform(0, 1, -1, 0, 450, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 600, 450);
      ctx.drawImage(source, (600 - width) / 2, (450 - height) / 2, width, height);
    };
    draw();
    const out = canvas.captureStream(CAMERA_STREAM_FPS);
    const stopDrawTicker = startFrameTicker(CAMERA_STREAM_FPS, draw);
    const track = out.getVideoTracks()[0];
    const cleanup = () => {
      stopDrawTicker();
      source.pause();
      source.srcObject = null;
      out.getTracks().forEach((t) => t.stop());
      stopRaw();
    };
    if (!track) {
      cleanup();
      throw new DOMException('Canvas video track unavailable', 'NotSupportedError');
    }
    return { raw, track, cleanup };
  };

  const setLocalMediaEnabled = async (kind, enabled) => {
    if (closed) return;
    const m = media[kind];
    if (!enabled) {
      m.generation += 1;
      const cleanup = m.cleanup;
      m.cleanup = null;
      setMediaState(kind, 'disabled');
      if (cleanup) await cleanup().catch(() => {});
      return;
    }
    if (m.state !== 'disabled') return;
    if (room.state !== ConnectionState.Connected) {
      reportLocalMediaError(kind, new Error('Room not connected'));
      return;
    }
    const generation = ++m.generation;
    const active = () => !closed && m.generation === generation;
    setMediaState(kind, 'starting');
    try {
      if (kind === 'microphone') {
        const pub = await room.localParticipant.setMicrophoneEnabled(true);
        if (!active()) {
          await room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
          return;
        }
        m.cleanup = async () => {
          await room.localParticipant.setMicrophoneEnabled(false);
        };
        pub?.track?.mediaStreamTrack?.addEventListener?.('ended', () => {
          if (active()) {
            setLocalMediaEnabled(kind, false);
            reportLocalMediaError(kind, new DOMException('Media source ended', 'NotReadableError'));
          }
        });
      } else {
        const cam = await openCamera(active);
        if (!cam) return;
        if (!active()) {
          cam.cleanup();
          return;
        }
        /* 门口只解 H.264：不能让 LiveKit 默认选 VP8，也不开 simulcast（Bridge 原样转发一路）。 */
        const pub = await room.localParticipant.publishTrack(cam.track, {
          source: Track.Source.Camera,
          videoCodec: 'h264',
          backupCodec: false,
          simulcast: false,
          videoEncoding: { maxBitrate: CAMERA_MAX_BITRATE_BPS, maxFramerate: CAMERA_STREAM_FPS },
          /* 带宽 / CPU 不够时只降码率，分辨率、帧率都不让浏览器主动降（同 kvsViewer：门口按固定的 450x600 解码显示） */
          degradationPreference: KEEP_ALL,
        });
        /* 浏览器不认这个取值时 livekit-client 只记一条警告、什么都没设上：退一步，只保分辨率 */
        const sent = pub?.track;
        if (sent?.sender) {
          await sent.setDegradationPreference(KEEP_ALL);
          if (sent.sender.getParameters().degradationPreference !== KEEP_ALL) {
            await sent.setDegradationPreference(KEEP_RESOLUTION);
          }
          logi('camera degradationPreference', sent.sender.getParameters().degradationPreference);
        }
        const cleanup = async () => {
          try {
            if (pub?.track) await room.localParticipant.unpublishTrack(pub.track, true);
          } finally {
            cam.cleanup();
            if (!closed) onLocalStream?.(null);
          }
        };
        if (!active()) {
          await cleanup();
          return;
        }
        m.cleanup = cleanup;
        cam.raw.getVideoTracks()[0]?.addEventListener?.('ended', () => {
          if (active()) {
            setLocalMediaEnabled(kind, false);
            reportLocalMediaError(kind, new DOMException('Media source ended', 'NotReadableError'));
          }
        });
        onLocalStream?.(cam.raw);
      }
      setMediaState(kind, 'enabled');
      logi(kind + ' enabled');
    } catch (err) {
      if (!active()) return;
      m.generation += 1;
      setMediaState(kind, 'disabled');
      logi(kind + ' unavailable', err?.name, err?.message);
      reportLocalMediaError(kind, err);
    }
  };

  /* ---- 远端 ---- */

  const fail = (key, detail) => {
    if (closed || ended) return;
    ended = true;
    logi('fail', key);
    close();
    onError?.(key, detail);
  };

  const endCall = (why) => {
    if (closed || ended) return;
    ended = true;
    logi('ended', why);
    close();
    onEnded?.();
  };

  /* 门口画面暂时没了：给一段宽限，期间 Bridge 回来（设备重连 / LiveKit 重连）就继续。 */
  const startGrace = (why) => {
    if (closed || !connectedOnce || graceTimer) return;
    logi('grace start', why);
    say('reconnecting');
    graceTimer = setTimeout(() => endCall(why), DISCONNECT_GRACE_MS);
  };
  const stopGrace = () => {
    if (!graceTimer) return;
    clearTimeout(graceTimer);
    graceTimer = null;
    say('reconnected');
  };

  let deliverTimer = null;
  const deliver = () => {
    clearTimeout(deliverTimer);
    if (closed || delivered) return;
    delivered = true;
    connectedOnce = true;
    clearTimeout(connectTimer);
    say('playing');
    onStream?.(doorStream);
  };

  const connectTimer = setTimeout(() => {
    if (!delivered) fail('errTimeout');
  }, CONNECT_TIMEOUT_MS);

  const onDoorState = (state) => {
    if (closed || ended || !state) return;
    logi('door state', state);
    if (state === 'offline') {
      fail('errDoorOffline');
    } else if (state === 'reconnecting') {
      startGrace('door reconnecting');
    } else if (state === 'connected') {
      const hasVideo = doorStream.getVideoTracks().some((t) => t.readyState === 'live');
      if (hasVideo) stopGrace();
    }
  };

  /* ---- AI 会话期间的房间能力 ---- */

  /* 当前提供能力的 ai: 参与者。正常只有一个；交接瞬间可能两个都在，取第一个声明了能力的。 */
  let aiIdentity = '';
  let aiFeatures = NO_AI;
  const refreshAi = () => {
    if (closed) return;
    let identity = '';
    let features = NO_AI;
    room.remoteParticipants.forEach((participant) => {
      if (identity || !isAi(participant)) return;
      const offered = aiFeaturesOf(participant);
      if (offered.say || offered.transcript) {
        identity = participant.identity;
        features = offered;
      }
    });
    aiIdentity = identity;
    if (Object.keys(NO_AI).every((key) => features[key] === aiFeatures[key])) return;
    aiFeatures = features;
    logi('ai features', identity || '-', JSON.stringify(features));
    onAiChat?.({ ...features });
  };

  /* 访客转写：只收 ai: 发来的。处理器按 topic 注册在房间上，进房前注册、关闭时注销。 */
  room.registerTextStreamHandler(AI_TRANSCRIPT_TOPIC, async (reader, participantInfo) => {
    if (closed || !participantInfo?.identity?.startsWith(AI_PREFIX)) return;
    try {
      const text = await reader.readAll();
      if (closed || !text) return;
      const attributes = reader.info?.attributes || {};
      onTranscript?.({
        segment: attributes.segment || reader.info?.id || '',
        text,
        final: attributes.final === 'true',
        ...(attributes.language ? { language: attributes.language } : {}),
      });
    } catch (err) {
      logi('transcript read failed', err?.name, err?.message);
    }
  });

  /* AI 发言：同样只收 ai: 发来的；每句只推送一次 */
  room.registerTextStreamHandler(AI_REPLY_TOPIC, async (reader, participantInfo) => {
    if (closed || !participantInfo?.identity?.startsWith(AI_PREFIX)) return;
    try {
      const text = await reader.readAll();
      if (closed || !text) return;
      const attributes = reader.info?.attributes || {};
      onReply?.({
        id: attributes.reply || reader.info?.id || '',
        text,
        interrupted: attributes.interrupted === 'true',
      });
    } catch (err) {
      logi('reply read failed', err?.name, err?.message);
    }
  });

  /** 向房间里的 AI 发一次请求，返回应答里的内容（不是 JSON 时为空对象）。失败抛 aiError(reason) */
  const askAi = async (method, payload) => {
    let reply;
    try {
      reply = await room.localParticipant.performRpc({
        destinationIdentity: aiIdentity,
        method,
        payload: JSON.stringify(payload),
      });
    } catch (err) {
      const reason = err instanceof RpcError && AI_ERRORS.has(err.message) ? err.message : 'failed';
      logi('ai request failed', method, reason, err?.code);
      throw aiError(reason, failureReason(err));
    }
    try {
      return JSON.parse(reply) || {};
    } catch {
      return {};
    }
  };

  /** 切换由谁应答访客：true 为 AI 接管，false 为主人打字。返回切换后的状态 */
  const aiTakeover = async (on) => {
    if (closed || !aiIdentity) throw aiError('NOT_READY');
    return (await askAi(AI_TAKEOVER_METHOD, { on })).on;
  };

  /**
   * 打字代说：返回即表示 Worker 已受理（不表示说完）。失败抛 aiError(reason)。
   * id 为这句的编号，Worker 落库时沿用，文字代聊的历史里同一句的编号相同（旧版 Worker 忽略它）。
   */
  const aiSay = async (text, id) => {
    if (closed || !aiIdentity || !aiFeatures.say) throw aiError('NOT_READY');
    const { speechId } = await askAi(AI_SAY_METHOD, id ? { text, id } : { text });
    return { speechId };
  };

  const subscribeWanted = (pub, participant) => {
    /* 门口的音视频都要；其他手机只要声音。 */
    const want = isDoor(participant) || pub.kind === Track.Kind.Audio;
    if (pub.isSubscribed !== want) pub.setSubscribed(want);
  };

  room
    .on(RoomEvent.TrackPublished, (pub, participant) => subscribeWanted(pub, participant))
    .on(RoomEvent.ParticipantConnected, (participant) => {
      participant.trackPublications.forEach((pub) => subscribeWanted(pub, participant));
      if (isAi(participant)) refreshAi();
    })
    .on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
      if (closed) return;
      if (isDoor(participant)) {
        doorStream
          .getTracks()
          .filter((t) => t.kind === track.kind)
          .forEach((t) => doorStream.removeTrack(t));
        doorStream.addTrack(track.mediaStreamTrack);
        logi('door track', track.kind);
        if (track.kind === Track.Kind.Video) stopGrace();
        if (!delivered && doorStream.getVideoTracks().length) {
          /* 等声音也到了再交给 <video>：有的 WebView 不播放赋值之后才加进流的音轨。
             声音迟迟不来（Bridge 转码不可用）也不能卡住画面，最多等 1.5 秒。 */
          if (doorStream.getAudioTracks().length) deliver();
          else if (!deliverTimer) deliverTimer = setTimeout(deliver, DOOR_AUDIO_WAIT_MS);
        }
        return;
      }
      if (track.kind === Track.Kind.Audio) {
        /* 自己建 <audio>，不用 track.attach()：本机开麦、页面回到前台时，LiveKit 会把它挂出去的元素
           全部取消静音，扬声器关着也照样出声。自己建的它管不到，出不出声只看 setRemoteAudio。 */
        const el = document.createElement('audio');
        el.autoplay = true;
        el.srcObject = new MediaStream([track.mediaStreamTrack]);
        el.muted = peerMuted;
        el.volume = peerVolume;
        el.style.display = 'none';
        document.body.appendChild(el);
        peerAudio.set(track.sid, el);
        logi('peer audio from', participant.identity);
      }
    })
    .on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
      if (isDoor(participant)) {
        doorStream.removeTrack(track.mediaStreamTrack);
        if (track.kind === Track.Kind.Video) startGrace('door video gone');
        return;
      }
      const el = peerAudio.get(track.sid);
      if (el) {
        el.srcObject = null;
        el.remove();
        peerAudio.delete(track.sid);
      }
    })
    .on(RoomEvent.ParticipantDisconnected, (participant) => {
      if (isDoor(participant)) startGrace('bridge left');
      if (isAi(participant)) refreshAi();
    })
    .on(RoomEvent.ParticipantAttributesChanged, (changed, participant) => {
      if (isDoor(participant) && changed && DOOR_STATE_ATTR in changed) onDoorState(changed[DOOR_STATE_ATTR]);
      if (isAi(participant) && changed && (AI_FEATURES_ATTR in changed || AI_TAKEOVER_ATTR in changed)) refreshAi();
    })
    .on(RoomEvent.Reconnecting, () => startGrace('livekit reconnecting'))
    .on(RoomEvent.Reconnected, () => {
      /* LiveKit 恢复了，但门口画面要等 TrackSubscribed 才算真回来。 */
      const hasVideo = doorStream.getVideoTracks().some((t) => t.readyState === 'live');
      if (hasVideo) stopGrace();
    })
    .on(RoomEvent.Disconnected, (reason) => {
      if (closed) return;
      logi('disconnected', reason);
      if (connectedOnce) endCall('room disconnected');
      else fail('errSignalingClosed', { code: DisconnectReason[reason] ?? reason });
    });

  if (!url || !token) {
    setTimeout(() => fail('errBadConfig'), 0);
  } else {
    say('connecting');
    room
      .connect(url, token, { autoSubscribe: false })
      .then(() => {
        if (closed) return;
        logi('room connected', room.name, 'as', room.localParticipant.identity);
        room.remoteParticipants.forEach((participant) =>
          participant.trackPublications.forEach((pub) => subscribeWanted(pub, participant))
        );
        /* 进房时 Bridge 已经报了离线（重连失败、正要离开）：直接提示，不等超时。 */
        room.remoteParticipants.forEach((participant) => {
          if (isDoor(participant) && participant.attributes?.[DOOR_STATE_ATTR] === 'offline') onDoorState('offline');
        });
        /* AI 已经在房间里（先开 AI、后看画面）：直接带出它的能力 */
        refreshAi();
        /* 控制通道由 Bridge 负责，开麦/开摄像头不需要等设备确认。 */
        say('observation_supported');
        say('answered');
      })
      .catch((err) => {
        logi('connect failed', err?.name, err?.message);
        fail('errSignaling', err);
      });
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(connectTimer);
    clearTimeout(graceTimer);
    clearTimeout(deliverTimer);
    Object.values(media).forEach((m) => {
      m.generation += 1;
      const cleanup = m.cleanup;
      m.cleanup = null;
      cleanup?.().catch(() => {});
    });
    cleanupRemote();
    room.unregisterTextStreamHandler(AI_TRANSCRIPT_TOPIC);
    room.unregisterTextStreamHandler(AI_REPLY_TOPIC);
    room.disconnect().catch(() => {});
  }

  return {
    close,
    setCameraEnabled: (enabled) => setLocalMediaEnabled('camera', enabled),
    setMicrophoneEnabled: (enabled) => setLocalMediaEnabled('microphone', enabled),
    /* 其他手机的声音跟随扬声器开关和音量（门口的声音由调用方的 <video> 控制）。 */
    setRemoteAudio: ({ muted, volume }) => {
      if (typeof muted === 'boolean') peerMuted = muted;
      if (typeof volume === 'number') peerVolume = Math.max(0, Math.min(1, volume));
      peerAudio.forEach((el) => {
        el.muted = peerMuted;
        el.volume = peerVolume;
        if (!peerMuted) el.play?.().catch(() => {});
      });
    },
    aiSay,
    aiTakeover,
  };
}
