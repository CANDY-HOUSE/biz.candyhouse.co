import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Sheet } from '@/components/Sheet';
import { Box, Button, ButtonBase, CircularProgress, Typography, useMediaQuery, useTheme } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { useTranslation } from 'react-i18next';
import { SettingsRow } from '../SettingsGroup';
import WorkUploadSheet from '@/components/market/WorkUploadSheet';
import { WORK_POLL_MS, listAllFace3Works, workProblemText } from '@/components/market/face3Works';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { isGuestAppSession } from '@/services/appSession';
import { failureMessage, failureReason, notifyOperationFailure } from '@/services/operationFailure';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';
import { pickText } from '@/utils/localText';
import { sortByName } from './welcomeVidText';

/**
 * Face3 設定頁「AI 管家」分組裡的「形象」一行（分組由 PeripheralDeviceSetting 給）：AI 管家在門鈴螢幕上的樣子，
 * 從服務端的片庫裡選一個，或者選「關閉」。現在是識別成功後播放；被召喚時也用選的這個做形象
 * （雲端按當前選擇取，關閉播放不影響）。
 * 片庫末尾的「+」上傳自己的作品（同擴展功能「我的作品」的上傳），轉碼審核通過後出現在片庫裡。
 *
 * 數據都從 Face3_qr 取（useFace3 的 watchFace3('settingsGet') / listFace3WelcomeVids / setFace3WelcomeVid；當前選擇與設備的其他設置是同一筆常駐讀取）。
 * Face3 一律顯示這一行：打開設置頁先查當前選擇，查不到（網絡或雲端尚未支持）時行上顯示「未獲取」，
 * 仍可點開 —— 點開時再查一次，片庫加載失敗可點擊重試；能否保存由雲端按鑰匙級別判定。
 * 片庫打開時一頁頁取完，按名稱排序。默認那個（雲端回包的 defaultVid）就是固件出廠內置的那段，
 * 排在第一個，加「默認」標記；沒選過時當前選擇就是它。
 * 保存後門鈴下次開機聯網時自己同步：選默認就回到內置那套，選別的就下載替換。
 */

/* 门铃屏幕：用户看到的是 600×450 横屏。预览按这个比例显示，空间够时 1:1，不放大、不裁剪 */
const SCREEN_W = 600;
const SCREEN_H = 450;
/* 横向布局（宽屏）：左边预览、右边片库；右栏宽度够放三列缩略图，高度与左栏大致齐平、超出就滚动 */
const LIST_W = 400;
const LIST_MAX_H = 520;
const COLUMN_GAP = 24;
const PAGE_SIZE = 20;
/* 弹窗里选中「关闭」时 picked 的值；其余时候 picked 是动画的 id */
const OFF = 'off';

const iconPictureSx = { bgcolor: ios.card, color: ios.secondaryLabel };

/* 片库里的一格：上面 4:3 的画面（同门铃屏幕），下面一行名称 */
function Tile({ label, selected, disabled, pictureSx, onClick, children, ...other }) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      sx={{
        display: 'block',
        borderRadius: 2,
        overflow: 'hidden',
        border: 2,
        borderColor: selected ? 'primary.main' : 'transparent',
        textAlign: 'center',
      }}
      {...other}
    >
      <Box sx={{ position: 'relative', aspectRatio: `${SCREEN_W} / ${SCREEN_H}`, ...pictureSx }}>
        {children}
        {selected && (
          <CheckCircleIcon
            color="primary"
            sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'white', borderRadius: '50%' }}
          />
        )}
      </Box>
      <Typography sx={{ fontSize: 13, py: 0.5, px: 0.5 }} noWrap>
        {label}
      </Typography>
    </ButtonBase>
  );
}

/** 4:3 橫屏框：寬度跟隨容器，最多 600px（1:1）；高度按比例。
 * 手機上它固定在頂部，所以高度不超過視窗的 45%（寬度跟著縮），矮的視窗裡片庫仍然露得出來 */
const screenSx = {
  width: '100%',
  maxWidth: { xs: `min(${SCREEN_W}px, 45dvh * ${SCREEN_W} / ${SCREEN_H})`, md: SCREEN_W },
  aspectRatio: `${SCREEN_W} / ${SCREEN_H}`,
  mx: 'auto',
  borderRadius: 2,
  overflow: 'hidden',
  bgcolor: '#000',
  position: 'relative',
};

/* 手機上預覽區留在頂部、片庫在它下面捲，點哪一段都看得到它播（寬螢幕上左欄本來就不動）。
 * 這一塊蓋住彈窗內容區的上內距（sticky 的位移從內距裡面算起），寫法同 CheckTable 的搜尋框 */
const previewSx = {
  position: { xs: 'sticky', md: 'static' },
  top: '-16px',
  zIndex: 1,
  mt: { xs: '-16px', md: 0 },
  pt: { xs: '16px', md: 0 },
  pb: { xs: '8px', md: 0 },
  bgcolor: { xs: ios.background, md: 'transparent' },
};

const centerSx = { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };

/**
 * @param {object} props
 * @param {string} props.deviceUUID
 */
export default function Face3UnlockClipSetting({ deviceUUID }) {
  const { t, i18n } = useTranslation();
  const { gFace3, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { watchFace3, listFace3WelcomeVids, listFace3WelcomeVidsMore, setFace3WelcomeVid, listFace3WorksOnce } = gFace3;

  /* 当前选择：status 为 loading / ok / error；ok 时带 welcomeVid、canEdit、item（当前那项）、off（关着） */
  const [current, setCurrent] = useState({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [listError, setListError] = useState(false);
  useFailureToast(listError, 'components/Face3UnlockClipSetting.loadList');
  const [loading, setLoading] = useState(false);
  /* 默认那个（= 固件出厂内置）的 id，随查询 / 列表回包给出 */
  const [defaultVid, setDefaultVid] = useState(null);
  /* 弹窗里选中的 id（或 OFF）；没查到当前选择时为 null */
  const [picked, setPicked] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  /* 点了「+」，正在问云端还能不能传 */
  const [checkingWorks, setCheckingWorks] = useState(false);
  /* 上传弹窗开着时是 { maxBytes } */
  const [upload, setUpload] = useState(null);
  /* 刚传上去、还在转码审核的那件作品：{ workId } */
  const [pendingWork, setPendingWork] = useState(null);
  const videoRef = useRef(null);
  /* 宽屏横向（左预览、右片库，片库自己滚动）；手机等窄屏仍上下排（整个弹窗滚动） */
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const listAbortRef = useRef(null);
  const worksAbortRef = useRef(null);
  /* 弹窗里用户点过卡片没有：没点过时，晚到的查询结果可以改选中项 */
  const pickTouchedRef = useRef(false);

  /* 没查到时再查一次：换一个数，下面的常驻读取重新挂一次 */
  const [attempt, setAttempt] = useState(0);
  const refreshCurrent = () => setAttempt((n) => n + 1);
  const shown = useRef(false);

  /* 当前选择：这台的设置是常驻读取（和画面框是同一笔），别的画面换了这台的视频，云端把新的推过来。
     已查到过的不因为之后的一次失败被冲掉，也不提示 */
  useEffect(() => {
    shown.current = false;
    setCurrent({ status: 'loading' });
    return watchFace3('settingsGet', deviceUUID, undefined, (res) => {
      if (res?.success && res.data?.welcomeVid) {
        const { welcomeVid, canEdit, item, welcomeVidOff } = res.data;
        shown.current = true;
        setCurrent({ status: 'ok', welcomeVid, canEdit: !!canEdit, item: item || null, off: !!welcomeVidOff });
        if (res.data.defaultVid) setDefaultVid(res.data.defaultVid);
        if (!pickTouchedRef.current) setPicked(welcomeVidOff ? OFF : welcomeVid);
      } else {
        setCurrent((prev) => (prev.status === 'ok' ? prev : { status: 'error' }));
        if (!res?.success && !shown.current) operationFailed('components/Face3UnlockClipSetting.refreshCurrent', res);
      }
    });
  }, [deviceUUID, watchFace3, operationFailed, attempt]);

  useEffect(
    () => () => {
      listAbortRef.current?.abort();
      worksAbortRef.current?.abort();
    },
    []
  );

  /* 片庫的第一頁是常駐讀取（彈窗開著的期間）：這次的回包、之後片庫變了（作品審核完了、買了新的）雲端推來的回包都走這裡，
     後面各頁跟著它重新取。取到一半又來了新的第一頁：前一輪作廢（latest 記著最新的一輪） */
  const loadList = useCallback(() => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setListError(false);
    let latest;
    listFace3WelcomeVids(
      deviceUUID,
      PAGE_SIZE,
      async (first) => {
        latest = first;
        const all = [];
        for (
          let res = first;
          ;
          res = await listFace3WelcomeVidsMore(deviceUUID, res.data.nextCursor, PAGE_SIZE, signal)
        ) {
          if (signal.aborted || latest !== first) return;
          if (!res?.success || !Array.isArray(res.data?.items)) {
            setLoading(false);
            setListError(res?.success ? true : failureReason(res));
            return;
          }
          /* 翻頁途中有影片被撤掉時，伺服端會從頭再給一遍：按 id 去重 */
          const seen = new Set(all.map((i) => i.welcomeVid));
          all.push(...res.data.items.filter((i) => !seen.has(i.welcomeVid)));
          if (!res.data.nextCursor) break;
        }
        setLoading(false);
        setItems(all);
        if (first.data.defaultVid) setDefaultVid(first.data.defaultVid);
      },
      signal
    );
  }, [deviceUUID, listFace3WelcomeVids, listFace3WelcomeVidsMore]);

  const itemOf = (id) =>
    items.find((i) => i.welcomeVid === id) || (current?.item?.welcomeVid === id ? current.item : null);
  const nameOf = (id) => pickText(itemOf(id)?.name, i18n.language);
  const descOf = (id) => pickText(itemOf(id)?.desc, i18n.language);

  /* 点卡片：选中并播放（声音要在点击里起播，手机上才放得出来） */
  const play = (id) => {
    pickTouchedRef.current = true;
    setPicked(id);
    const video = videoRef.current;
    const item = itemOf(id);
    if (!video || !item?.preview) {
      setPlaying(false);
      return;
    }
    if (video.src !== item.preview) {
      video.src = item.preview;
      video.poster = item.poster || '';
    }
    video.currentTime = 0;
    video.muted = false;
    video.play().then(
      () => setPlaying(true),
      () => setPlaying(false)
    );
  };

  const pickOff = () => {
    pickTouchedRef.current = true;
    setPicked(OFF);
    videoRef.current?.pause();
  };

  /* 打开、或换了选中项：把这一套放进预览区（不自动出声，点卡片才播） */
  useEffect(() => {
    const video = videoRef.current;
    const item = items.find((i) => i.welcomeVid === picked) || current?.item;
    if (!open || !video || !item?.preview || item.welcomeVid !== picked || video.src === item.preview) return;
    video.src = item.preview;
    video.poster = item.poster || '';
  }, [open, picked, items, current]);

  const currentPick = current.off ? OFF : current.welcomeVid;

  const close = () => {
    videoRef.current?.pause();
    listAbortRef.current?.abort();
    worksAbortRef.current?.abort();
    setCheckingWorks(false);
    setLoading(false);
    setPlaying(false);
    setOpen(false);
  };

  const openDialog = () => {
    pickTouchedRef.current = false;
    setPicked(currentPick || null);
    /* 之前没查到当前选择：点开时再查一次 */
    if (current.status !== 'ok') refreshCurrent();
    /* 每次打开重新加载：预览地址 1 小时就过期 */
    setItems([]);
    setOpen(true);
    loadList();
  };

  const failureText = (res) =>
    failureMessage(
      t,
      res,
      t(res?.message === 'no_permission' ? 'face3.unlockClip.noPermission' : 'face3.unlockClip.saveFailed')
    );

  const save = async () => {
    setSaving(true);
    const off = picked === OFF;
    const res = await setFace3WelcomeVid(
      deviceUUID,
      off ? { welcomeVidOff: true } : { welcomeVid: picked, welcomeVidOff: false }
    );
    setSaving(false);
    if (!res?.success) {
      notifyOperationFailure(setSnackbarValue, 'components/Face3UnlockClipSetting.save', failureText(res));
      return;
    }
    setCurrent((prev) => ({
      ...prev,
      status: 'ok',
      /* 没查到过当前选择却保存成功了，说明有修改权限 */
      canEdit: prev.status === 'ok' ? prev.canEdit : true,
      off,
      ...(off ? {} : { welcomeVid: picked, item: itemOf(picked) }),
    }));
    setSnackbarValue({ open: true, msg: t('face3.unlockClip.saved') });
    close();
  };

  /* 点「+」：先问云端还能不能传（件数上限、文件大小上限都由它给），能传才开上传弹窗 */
  const openUpload = async () => {
    const controller = new AbortController();
    worksAbortRef.current = controller;
    setCheckingWorks(true);
    const loaded = await listAllFace3Works(listFace3WorksOnce, controller.signal);
    if (controller.signal.aborted) return;
    setCheckingWorks(false);
    if (!loaded.works) {
      operationFailed('components/Face3UnlockClipSetting.openUpload', loaded.failure, t('market.works.loadFailed'));
      return;
    }
    const { items: works, max, uploadMaxBytes } = loaded.works;
    if (works.length >= max) {
      setSnackbarValue({ open: true, msg: t('market.works.full', { max }) });
      return;
    }
    setUpload({ maxBytes: uploadMaxBytes });
  };

  /* 刚传上去的那件还在转码和审核：隔一会儿问一次结果。通过了重新读片库（它就在里面了），没通过说明原因 */
  useEffect(() => {
    if (!pendingWork) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const loaded = await listAllFace3Works(listFace3WorksOnce, controller.signal);
      if (controller.signal.aborted) return;
      if (!loaded.works) {
        setPendingWork(null);
        operationFailed('components/Face3UnlockClipSetting.pendingWork', loaded.failure, t('market.works.loadFailed'));
        return;
      }
      const work = loaded.works.items.find((it) => it.workId === pendingWork.workId);
      if (work?.status === 'processing') {
        setPendingWork({ workId: work.workId });
        return;
      }
      setPendingWork(null);
      if (work?.status === 'approved') {
        setSnackbarValue({
          open: true,
          msg: t('face3.unlockClip.workReady', { name: pickText(work.name, i18n.language) }),
        });
        if (open) loadList();
      } else if (work) {
        notifyOperationFailure(
          setSnackbarValue,
          'components/Face3UnlockClipSetting.pendingWork',
          workProblemText(t, work)
        );
      }
    }, WORK_POLL_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pendingWork, open, loadList, listFace3WorksOnce, operationFailed, setSnackbarValue, t, i18n.language]);

  /* 查到了且没有权限才不让点；还没查到时先放行，保存时由云端判定 */
  const editable = current.status !== 'ok' || current.canEdit;
  const rowValue =
    current.status === 'ok'
      ? current.off
        ? t('face3.unlockClip.off')
        : nameOf(current.welcomeVid)
      : current.status === 'error'
        ? t('face3.unlockClip.unavailable')
        : '';
  const pickedOff = picked === OFF;
  const pickedItem = picked && !pickedOff ? itemOf(picked) : null;
  /* 上传作品要登录的账号（同扩展功能的页面） */
  const canUpload = !isGuestAppSession() && gStripe.customerInfo.isAnonymous === false;
  const sorted = sortByName(items, i18n.language, (i) => i.welcomeVid === defaultVid);
  /* 片库读到了（或没读到、已经停下）才画末尾那两格；重新读的时候原来的还在，不跟着闪 */
  const listShown = items.length > 0 || !loading;

  return (
    <>
      <SettingsRow label={t('face3.unlockClip.title')} value={rowValue} onClick={editable ? openDialog : undefined} />

      <Sheet
        open={open}
        title={t('face3.unlockClip.title')}
        busy={saving}
        canConfirm={!!picked && picked !== currentPick}
        /* 预览区 600px（电脑上按门铃屏幕 1:1 显示）+ 左右各 16px 内边距；横向时再加右栏片库 */
        maxWidth={wide ? SCREEN_W + COLUMN_GAP + LIST_W + 32 : SCREEN_W + 32}
        page
        onClose={close}
        onConfirm={save}
      >
        <Box
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            gap: { md: `${COLUMN_GAP}px` },
            alignItems: { md: 'flex-start' },
          }}
        >
          {/* 左栏：预览区（和门铃屏幕同为 600×450 横屏）、名称简介、提示 */}
          <Box
            sx={{
              display: { xs: 'contents', md: 'block' },
              flex: { md: '1 1 auto' },
              minWidth: 0,
              width: '100%',
              maxWidth: { md: SCREEN_W },
            }}
          >
            <Box sx={previewSx}>
              <Box sx={screenSx}>
                <Box
                  component="video"
                  ref={videoRef}
                  playsInline
                  preload="metadata"
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  onClick={() => pickedItem && play(picked)}
                  sx={{
                    display: pickedItem ? 'block' : 'none',
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    cursor: 'pointer',
                  }}
                />
                {pickedOff && (
                  <Box sx={{ ...centerSx, color: 'rgba(255,255,255,0.5)' }}>
                    <CloseRoundedIcon sx={{ fontSize: 56 }} />
                  </Box>
                )}
                {pickedItem && !playing && (
                  <Box sx={{ ...centerSx, pointerEvents: 'none' }}>
                    <Box
                      sx={{
                        width: 56,
                        height: 56,
                        borderRadius: '50%',
                        bgcolor: 'rgba(0,0,0,0.55)',
                        color: 'white',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <PlayArrowIcon fontSize="large" />
                    </Box>
                  </Box>
                )}
              </Box>
            </Box>
            <Typography sx={{ mt: { md: 1 }, textAlign: 'center', fontWeight: 500 }}>
              {pickedOff ? t('face3.unlockClip.off') : nameOf(picked)}
            </Typography>
            <Typography sx={{ textAlign: 'center', color: 'text.secondary', fontSize: 13, minHeight: 20 }}>
              {descOf(picked)}
            </Typography>
            <Typography sx={{ mt: 1, color: 'text.secondary', fontSize: 12 }}>
              {t('face3.unlockClip.syncHint')}
            </Typography>
          </Box>

          {/* 右栏：片库（横向时自己滚动，高度与左栏大致齐平） */}
          <Box
            sx={{
              flex: { md: `0 0 ${LIST_W}px` },
              width: { xs: '100%', md: LIST_W },
              maxHeight: { md: LIST_MAX_H },
              overflowY: { md: 'auto' },
              mt: { xs: 2, md: 0 },
              pr: { md: 0.5 },
            }}
          >
            {/* 片库卡片：缩略图同为 4:3 横屏 */}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.5 }}>
              {sorted.map(({ welcomeVid: id, poster }) => (
                <Tile
                  key={id}
                  label={nameOf(id)}
                  selected={picked === id}
                  pictureSx={{ bgcolor: '#2A2A2E' }}
                  onClick={() => play(id)}
                >
                  {!poster ? (
                    <Box sx={{ ...centerSx, color: 'rgba(255,255,255,0.85)' }}>
                      <PlayArrowIcon />
                    </Box>
                  ) : (
                    <Box
                      component="img"
                      src={poster}
                      alt=""
                      loading="lazy"
                      sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  )}
                  {id === defaultVid && (
                    <Box
                      sx={{
                        position: 'absolute',
                        top: 4,
                        left: 4,
                        px: 0.75,
                        borderRadius: 1,
                        bgcolor: 'rgba(0,0,0,0.6)',
                        color: 'white',
                        fontSize: 11,
                        lineHeight: '18px',
                      }}
                    >
                      {t('face3.unlockClip.defaultTag')}
                    </Box>
                  )}
                </Tile>
              ))}
              {/* 片库之后：「+」上传自己的作品；「关闭」不播放动画 */}
              {listShown && canUpload && (
                <Tile
                  label={t(pendingWork ? 'market.works.status.processing' : 'market.upload.confirm')}
                  disabled={checkingWorks || !!pendingWork}
                  pictureSx={iconPictureSx}
                  onClick={openUpload}
                  aria-label={t('market.upload.title')}
                >
                  <Box sx={centerSx}>
                    {checkingWorks || pendingWork ? (
                      <CircularProgress size={24} />
                    ) : (
                      <AddRoundedIcon sx={{ fontSize: 36, color: 'primary.main' }} />
                    )}
                  </Box>
                </Tile>
              )}
              {listShown && (
                <Tile
                  label={t('face3.unlockClip.off')}
                  selected={pickedOff}
                  pictureSx={iconPictureSx}
                  onClick={pickOff}
                >
                  <Box sx={centerSx}>
                    <CloseRoundedIcon sx={{ fontSize: 36 }} />
                  </Box>
                </Tile>
              )}
            </Box>

            {/* 列表底部：加载中 / 失败重试 */}
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 40, mt: 1 }}>
              {loading && <CircularProgress size={20} />}
              {!loading && listError && (
                <Button size="small" onClick={loadList}>
                  {t('face3.unlockClip.loadFailed')}
                </Button>
              )}
            </Box>
          </Box>
        </Box>
      </Sheet>
      {upload && (
        <WorkUploadSheet
          maxBytes={upload.maxBytes}
          onClose={() => setUpload(null)}
          onDone={(workId) => {
            setUpload(null);
            setPendingWork({ workId });
          }}
        />
      )}
    </>
  );
}
