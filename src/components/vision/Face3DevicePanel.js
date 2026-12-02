import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Typography,
  useMediaQuery,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useTranslation } from 'react-i18next';
import { logOperationFailure } from '@/services/operationFailure';
import Face3Frame from './Face3Frame';
import Face3RecordingPlayer from './Face3RecordingPlayer';
import { Face3FrameClose, Face3RecordingTools } from './Face3Toolbar';
import { useFace3Context } from './face3Context';
import { useFace3ChatHidden, useFace3Pro } from './face3Pro';
import Face3EventRecordings, { recordingErrorKey, recordingTime } from './Face3EventRecordings';
import { canSaveMedia, mediaFileName, saveMedia } from './face3Utils';

const NO_PLAYBACK = { selected: null, media: null, playError: '' };

/**
 * 选中录像后的播放请求：取播放地址、记录错误、换一条时作废上一条的请求。
 * selected 选中的录像；media 取回的播放地址；playError 取地址失败的文案键
 * （选中了、media 和 playError 都还没有 = 正在取）。三者一起变，放一个 state。
 */
function useRecordingPlayback(deviceId, playFace3Recording) {
  const [playback, setPlayback] = useState(NO_PLAYBACK);
  const requestRef = useRef({ generation: 0, abort: null });

  useEffect(() => {
    const request = requestRef.current;
    return () => {
      request.generation++;
      request.abort?.abort();
    };
  }, []);

  const play = async (item) => {
    const request = requestRef.current;
    const generation = ++request.generation;
    setPlayback({ ...NO_PLAYBACK, selected: item });
    request.abort?.abort();
    request.abort = new AbortController();
    const response = await playFace3Recording(deviceId, item.recId, request.abort.signal);
    if (generation !== request.generation) return;
    if (!response.success || !response.data?.mp4 || response.data.recId !== item.recId) {
      setPlayback((current) => ({ ...current, playError: recordingErrorKey(response.message, true) }));
      return;
    }
    setPlayback((current) => ({ ...current, media: response.data }));
  };

  const stop = () => {
    requestRef.current.generation++;
    requestRef.current.abort?.abort();
    setPlayback(NO_PLAYBACK);
  };

  return { ...playback, play, stop };
}

/**
 * Face3 的画面与录像，放在设备详情页里，只有 Face3 才显示。
 * 从上到下：画面框（Face3Frame，与 Vision 列表的卡片是同一个）、事件录像（横向的一条，时间轴）；
 * 手机的详情页下面还有空，文字对话放在那里（见下面的 chatDock），其余情况对话叠在画面上。
 * PC 在详情页最上面，手机上是详情页默认显示的内容，设置走页头 ⋯（见 region.js）。
 *
 * 这里只管录像：点一张录像卡片，画面框就播它（卡片主题色描边，左上角"录像 · 时间"，右侧是下载 / 删除）；
 * 右上角的叉或再点一次那张卡片，回到默认。实时与录像互斥。其余（看实时、通话、AI、对话）都在 Face3Frame 里。
 *
 * 数据从 useFace3Context() 取（不订阅全局 GlobalStateContext），再用 memo 包住（见文件末尾）：
 * props 都是字符串，父页面因全局状态重渲时这里不跟着重渲，只在 Face3 自己的数据变了才重渲。
 */
function Face3DevicePanel({ deviceUUID: rawDeviceUUID, deviceName = '', keyLevel, fill = false }) {
  const { t, i18n } = useTranslation();
  const face3 = useFace3Context();
  const { devices, liveUUID, notify: setSnackbarValue } = face3;
  const deviceUUID = (rawDeviceUUID || '').toUpperCase();
  /* 录像按 Face3 的绑定关系鉴权，列表里还没有这台时先用详情页传来的编号和名称 */
  const device = deviceUUID
    ? devices.find((d) => (d.deviceUUID || '').toUpperCase() === deviceUUID) || { deviceUUID, deviceName }
    : null;

  /* 手机的详情页：画面、事件录像下面还空着大半屏，文字对话放到那里（不再叠在画面上）。
     宽屏、放在设备列表旁的面板（fill）没有这块空，对话照旧叠在画面上。
     没有对话可显示时（高级功能没点亮，或对话被隐藏）不留这一块，这一列和以前一样只有画面框和事件录像 */
  const narrow = useMediaQuery((theme) => theme.breakpoints.down('md'), { noSsr: true });
  const pro = useFace3Pro();
  const chatHidden = useFace3ChatHidden();
  const chatShown = pro && !chatHidden;
  const [chatDock, setChatDock] = useState(null);

  const playback = useRecordingPlayback(device?.deviceUUID, face3.playFace3Recording);
  /* 实时画面是 Face3Provider 里的会话：在 Vision 首页看着点进来，连接不断、直接接着看 */
  const stopLive = () => {
    if (deviceUUID && liveUUID === deviceUUID) face3.stop();
  };

  /* 点一条录像：在画面框里播放；再点一次正在看的那条就取消选中，回到默认（Vision logo + 播放按钮） */
  const playRecording = (item) => {
    if (playback.selected?.recId === item.recId) {
      playback.stop();
      return;
    }
    stopLive();
    playback.play(item);
  };

  /* 放录像时画面右侧的下载、删除。
     拍照、录制的失败提示同理：全局提示条不显示 error 级，用 warning 并另记诊断日志。 */
  const notify = (severity, key) => setSnackbarValue({ open: true, severity, msg: t(key) });
  const notifyFailure = (action, reason, key) => {
    logOperationFailure(`components/vision/Face3DevicePanel.${action}`, reason);
    notify('warning', key);
  };
  /* 访客（keyLevel 2）只能看不能删；拿不到级别时交给云端判断 */
  const canDelete = keyLevel === undefined || keyLevel === null || keyLevel === '' || Number(keyLevel) <= 1;
  const [downloading, setDownloading] = useState(false);
  /* 删除的步骤：null 没在删；'confirm' 确认框开着；'deleting' 已确认、等云端 */
  const [deleteStep, setDeleteStep] = useState(null);
  const deleting = deleteStep === 'deleting';
  const [removedRecIds, setRemovedRecIds] = useState(() => new Set());

  /* 下载：用播放地址把视频取回来，再按环境保存（PC 下载 / 手机分享面板 / APP 需壳支持，同实时录制）。
     S3 桶允许跨域 GET，所以前端能直接取。声音在 MP4 自带的音轨里（固件直接录进 MP4），下载的就是带声音的文件。
     不走缓存：画面框里的 <video> 播过同一地址时，缓存里那份是不带跨域头的，fetch 读到它会被 CORS 拦下 */
  const downloadRecording = async () => {
    const item = playback.selected;
    const url = playback.media?.mp4;
    if (!item || !url || downloading) return;
    if (!canSaveMedia('video')) {
      notify('info', 'face3.recordSaveUnsupported');
      return;
    }
    setDownloading(true);
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`http_${response.status}`);
      const blob = new Blob([await response.blob()], { type: 'video/mp4' });
      const name = mediaFileName(device?.deviceName || deviceUUID, 'mp4', new Date(recordingTime(item)));
      const result = await saveMedia(blob, name, 'video');
      if (result !== 'shared')
        notify('success', result === 'downloaded' ? 'face3.recordDownloaded' : 'face3.recordSaved');
    } catch (err) {
      if (err?.name !== 'AbortError')
        notifyFailure('download', err?.name || err?.message, 'face3.recordings.downloadFailed');
    } finally {
      setDownloading(false);
    }
  };

  /* 删除：先确认；成功后从列表隐去这条，并回到默认状态 */
  const deleteRecording = async () => {
    const item = playback.selected;
    if (!item || deleting) return;
    setDeleteStep('deleting');
    const response = await face3.deleteFace3Recording(deviceUUID, item.recId);
    setDeleteStep(null);
    if (!response.success) {
      if (response.message === 'no_permission') notify('warning', 'face3.recordings.deleteNoPermission');
      else notifyFailure('delete', response.message, 'face3.recordings.deleteFailed');
      return;
    }
    setRemovedRecIds((old) => new Set(old).add(item.recId));
    playback.stop(); // 确认框是模态的，删除期间选不了别的录像
    notify('success', 'face3.recordings.deleted');
  };

  /* Face3 列表随公司设备列表加载（App 启动 / 公司切换时 useManageDevice 自动拉取），
     直接打开详情页（刷新、推送冷启动）不需要再单独请求。 */

  const recordingLabel = (item) =>
    new Date(recordingTime(item)).toLocaleString(i18n.language, {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  /* 选中录像时放进画面框的内容：播放器（地址还没取到时转圈，取不到时提示并可重试）和它的按钮 */
  const renderRecording = () => (
    <>
      {playback.media ? (
        <Face3RecordingPlayer
          key={playback.selected.recId}
          media={playback.media}
          durationMs={playback.selected.durationMs}
          label={`${t('face3.recordings.tag')} · ${recordingLabel(playback.selected)}`}
          onRetry={() => playback.play(playback.selected)}
          onEnded={playback.stop}
        />
      ) : (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1.5,
            px: 3,
            textAlign: 'center',
          }}
        >
          {playback.playError ? (
            <>
              <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.85)' }}>
                {t(playback.playError)}
              </Typography>
              <Button
                variant="outlined"
                size="small"
                startIcon={<RefreshIcon />}
                onClick={() => playback.play(playback.selected)}
                sx={{ color: 'white', borderColor: 'rgba(255,255,255,0.5)' }}
              >
                {t('face3.retry')}
              </Button>
            </>
          ) : (
            <CircularProgress size={28} aria-label={t('face3.recordings.loading')} />
          )}
        </Box>
      )}
      {/* 右上角的叉回到默认画面（正中是看实时的播放按钮） */}
      <Face3FrameClose onClick={playback.stop} label={t('face3.cancel')} />
      {/* 记录按钮（下载、删除）：画面右侧，与看实时时的拍照、录制同一个位置 */}
      <Face3RecordingTools
        canDownload={Boolean(playback.media?.mp4)}
        downloading={downloading}
        onDownload={downloadRecording}
        canDelete={canDelete}
        deleting={deleteStep !== null}
        onDelete={() => setDeleteStep('confirm')}
      />
    </>
  );

  return (
    <Box sx={{ bgcolor: 'background.paper', height: fill ? '100%' : { xs: '100%', md: 'auto' } }}>
      {/* 从上到下：画面框、事件录像；手机的详情页再加文字对话。
          一屏放得下是这一列的规矩：事件录像高度固定、必须看得见，剩下的高度全给画面框。
          画面框占满宽度，高度最多到 16:9；这一列的高度是定的（放在设备列表旁的面板里，或窄屏的详情页）而且
          放不下时，被压矮的只有画面框（画面在里面按比例缩小、两侧留黑边），最矮 180px —— 再矮才轮到整列滚动 */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          px: { xs: 0, md: 2 },
          py: { xs: 0, md: 2 },
          height: fill ? '100%' : { xs: '100%', md: 'auto' },
          boxSizing: 'border-box',
        }}
      >
        <Face3Frame
          device={device}
          onStartLive={playback.stop}
          recording={playback.selected ? renderRecording() : null}
          chatDock={chatDock}
          sx={{ flex: '0 1 auto', minHeight: 180, ...(fill && { borderRadius: '16px' }) }}
        />
        {device && (
          <Box sx={{ flexShrink: 0, mt: 1, pb: { xs: 2, md: 0 } }}>
            <Face3EventRecordings
              key={device.deviceUUID}
              device={device}
              listRecordings={face3.listFace3Recordings}
              selectedRecId={playback.selected?.recId}
              onSelect={playRecording}
              removedRecIds={removedRecIds}
            />
          </Box>
        )}
        {/* 文字对话的位置：占满剩下的高度。高度不够时先压矮画面框（它最矮 180px），这里至少留得下几句话和输入框 */}
        {device && narrow && !fill && chatShown && (
          <Box ref={setChatDock} sx={{ position: 'relative', flex: '1 1 0', minHeight: 160 }} />
        )}
      </Box>

      {/* 删除录像前确认：删了云端就没有了 */}
      <Dialog open={deleteStep !== null} onClose={() => !deleting && setDeleteStep(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('face3.recordings.deleteConfirmTitle')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {playback.selected ? recordingLabel(playback.selected) : ''}
            {' · '}
            {t('face3.recordings.deleteConfirmText')}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button disabled={deleting} onClick={() => setDeleteStep(null)}>
            {t('face3.cancel')}
          </Button>
          <Button color="error" variant="contained" disableElevation disabled={deleting} onClick={deleteRecording}>
            {deleting ? <CircularProgress size={18} color="inherit" /> : t('face3.recordings.delete')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default React.memo(Face3DevicePanel);
