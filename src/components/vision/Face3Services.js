import React, { useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, CircularProgress, Popover, SvgIcon } from '@mui/material';
import { useTranslation } from 'react-i18next';
import LineIcon from '@/components/LineIcon';
import { AiBotLineIcon, frameButtonSx, guardPress } from './Face3Toolbar';
import { useFace3Settings } from './face3Pro';

/**
 * 高级功能（付费）：画面左下角第一个，平时只是一颗闪光图标，样子和画面上别的按钮一样；
 * 高级功能点亮、或这台的 AI 会话未结束时是主题色。
 * 点开，在它上方纵向排开（浮在页面最上层的弹出层，不受画面框大小限制：画面框比列表矮时也不被裁掉，
 * 上方放不下就往下挪到放得下的位置；点别处收起）：
 *   高级功能总开关 —— 点亮（这台设备的设置，存在云端，见 face3Pro）
 *   它点亮的四项，没点亮时变淡、不可用（例外：这台的 AI 会话未结束时「召唤 AI」照常显示状态、可以结束）。顺序：先是现在就能做的（召唤、看对话），再是设置，最后是不用操作的 ——
 *     召唤 AI   —— 行尾是按钮：点了转圈，把 AI 请进房间，门铃上出现数字人；召唤上之后按钮变成「结束」，
 *                  名称下面那行说明换成 AI 此刻的状态（启动中 / 聆听中 / …）（状态、排队、停止中都来自 AI 会话，见 face3Context）
 *     文字对话  —— 行尾的开关管画面上的对话显示还是隐藏；输入框接在对话下面，点它才把 AI 请进来（见 Face3AiChat）
 *     AI 接待   —— 一个开关，只存设置（见 face3Pro；云端按来访自动派 AI 的调度还没做）
 *     多人观看  —— 点亮后始终可用，没有开关
 *   各项前面各有一个对勾，点亮了才打；名称下面各有一行小字说明打开后会怎样
 * 这是付费功能：总开关那一行加粗，旁边标着"付费"。
 * 三个开关都是这台设备的设置，改要拥有者 / 管理员：读到这个账号不能改时开关不可点。
 * 关掉高级功能时，开着的 AI 一并关掉。入口宽度固定：通话那组按钮窄屏时挨着它排（位置见 face3Pro 的 FRAME_ROW）
 */

/**
 * 高级功能：闪光（一大一小两颗四角星，实心）。入口和总开关那一行都用它。
 * 别的图标是细线描边，它是例外：实心的一眼看出是"高级"的那个
 */
const PremiumIcon = (props) => (
  <SvgIcon viewBox="0 0 24 24" {...props}>
    <path d="M10 5c.8 4.6 2.9 6.7 7.5 7.5-4.6.8-6.7 2.9-7.5 7.5-.8-4.6-2.9-6.7-7.5-7.5C7.1 11.7 9.2 9.6 10 5z" />
    <path d="M18.5 3c.3 1.9 1.1 2.7 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.3 2.7-1.1 3-3z" />
  </SvgIcon>
);

/** AI 接待：门铃 */
const ReceptionLineIcon = (props) => (
  <LineIcon {...props}>
    <path d="M6.5 16.5v-5a5.5 5.5 0 0 1 11 0v5l1.5 2H5l1.5-2z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0M12 4V6" />
  </LineIcon>
);

/** 多人观看：两个人 */
const MultiViewLineIcon = (props) => (
  <LineIcon {...props}>
    <circle cx="9" cy="8.5" r="3" />
    <path d="M3 19c.5-3.2 2.9-5 6-5s5.5 1.8 6 5" />
    <path d="M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.5c1.9.7 3.1 2.2 3.5 4.5" />
  </LineIcon>
);

/** 文字对话：对话气泡 */
const TextChatLineIcon = (props) => (
  <LineIcon {...props}>
    <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-6.5L8 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z" />
    <path d="M8 9.5h8M8 12.75h5" />
  </LineIcon>
);

/** 已点亮：对勾（打在功能项前面） */
const IncludedLineIcon = (props) => (
  <LineIcon {...props}>
    <path d="M5.5 12.5l4.25 4.25L18.5 8" />
  </LineIcon>
);

/** 行尾的小开关：只是样子，整行才是开关（role="switch"） */
const MiniSwitch = ({ on }) => (
  <Box
    component="span"
    aria-hidden="true"
    sx={{
      position: 'relative',
      flexShrink: 0,
      width: 30,
      height: 18,
      borderRadius: 9,
      bgcolor: on ? 'primary.main' : 'rgba(255,255,255,0.3)',
      transition: 'background-color 150ms',
      '&::after': {
        content: '""',
        position: 'absolute',
        top: 2,
        left: on ? 14 : 2,
        width: 14,
        height: 14,
        borderRadius: '50%',
        bgcolor: '#FFFFFF',
        transition: 'left 150ms',
      },
    }}
  />
);

/* 一行：对勾（功能项才有）、图标、名称（下面可带一行说明 desc）、行尾的开关或 action（自带的按钮）。
   onToggle 有值时整行是开关，否则只是一行说明；
   dim = 还没点亮，整行变淡 */
const ServiceRow = ({
  icon,
  label,
  desc,
  status,
  on = false,
  disabled = false,
  dim = false,
  strong = false,
  tag,
  check,
  action,
  onToggle,
}) => {
  const content = (
    <>
      {/* 功能项前面的对勾：点亮了才打；没点亮时空着，各行仍对齐。总开关那一行不传 check，没有这一格 */}
      {check !== undefined && (
        <Box
          component="span"
          sx={{ width: 16, display: 'flex', flexShrink: 0, '& .MuiSvgIcon-root': { fontSize: 16 } }}
        >
          {check && <IncludedLineIcon />}
        </Box>
      )}
      {icon}
      <Box component="span" sx={{ minWidth: 0, textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
        </Box>
        {/* 名称下面一行小字：平时是说明；有 status（这一项此刻的状态）时换成它，用主题色 */}
        {(status || desc) && (
          <Box
            component="span"
            sx={{
              fontSize: 11,
              fontWeight: 400,
              lineHeight: '14px',
              ...(status ? { color: 'primary.main' } : { opacity: 0.7 }),
            }}
          >
            {status || desc}
          </Box>
        )}
      </Box>
      {tag && (
        <Box
          component="span"
          sx={{
            flexShrink: 0,
            px: '5px',
            borderRadius: '4px',
            fontSize: 10,
            fontWeight: 700,
            lineHeight: '16px',
            color: '#FFFFFF',
            bgcolor: 'primary.main',
          }}
        >
          {tag}
        </Box>
      )}
      <Box component="span" sx={{ flex: 1 }} />
      {onToggle && <MiniSwitch on={on} />}
      {action}
    </>
  );
  const rowSx = {
    width: '100%',
    minHeight: 40,
    py: '5px',
    px: '10px',
    gap: '8px',
    borderRadius: '10px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-start',
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: strong ? 700 : 400,
    opacity: dim ? 0.4 : 1,
    transition: 'opacity 150ms',
    '& .MuiSvgIcon-root': { fontSize: 20 },
    '&.Mui-disabled': { opacity: dim ? 0.4 : 0.7 },
  };
  if (!onToggle) return <Box sx={rowSx}>{content}</Box>;
  return (
    <ButtonBase role="switch" aria-checked={on} disabled={disabled} onClick={onToggle} sx={rowSx}>
      {content}
    </ButtonBase>
  );
};

/* 「召唤 AI」行尾的按钮：召唤 / 转圈 / 未成功（几秒后变回 召唤）；召唤上了就变成 结束（排队中是 取消），
   点了让 AI 退出。召唤上之后 AI 到了哪一步写在名称下面那一行（见 SUMMON_STATE_KEYS） */
const SUMMON_FAILED_MS = 3000;
/* AI 会话的阶段 → 名称下面那行状态的文案；没列出的阶段（云端以后新增的）一律显示「已召唤」 */
const SUMMON_STATE_KEYS = {
  PREPARING: 'face3.pro.statePreparing',
  LISTENING: 'face3.pro.stateListening',
  THINKING: 'face3.pro.stateThinking',
  REPLYING: 'face3.pro.stateReplying',
  STOPPING: 'face3.pro.stateStopping',
};
const SummonButton = ({ on, pending, stopping, queued, disabled, onClick }) => {
  const { t } = useTranslation();
  const asked = useRef(false);
  const wasPending = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const finished = wasPending.current && !pending;
    wasPending.current = pending;
    if (!finished || !asked.current) return undefined;
    asked.current = false;
    if (on || queued) return undefined;
    setFailed(true);
    const timer = setTimeout(() => setFailed(false), SUMMON_FAILED_MS);
    return () => clearTimeout(timer);
  }, [on, pending, queued]);
  const busy = pending || stopping;
  let label = t('face3.pro.summonAction');
  if (queued) label = t('face3.pro.summonCancel');
  else if (on) label = t('face3.pro.summonEnd');
  else if (failed) label = t('face3.pro.summonFailed');
  return (
    <ButtonBase
      disabled={disabled || busy}
      aria-pressed={on}
      aria-busy={busy}
      onClick={(event) => {
        asked.current = !on;
        setFailed(false);
        onClick(event);
      }}
      sx={{
        flexShrink: 0,
        minWidth: 56,
        height: 26,
        px: '10px',
        borderRadius: '13px',
        fontSize: 12,
        whiteSpace: 'nowrap',
        color: failed && !busy ? 'error.light' : '#FFFFFF',
        bgcolor: 'rgba(255,255,255,0.18)',
        /* 没点亮时整行已经变淡，按钮不再叠一层 */
        '&.Mui-disabled': { opacity: 1 },
      }}
    >
      {busy ? <CircularProgress size={14} color="inherit" /> : label}
    </ButtonBase>
  );
};

/**
 * deviceUUID / onSave(deviceUUID, patch)：哪台设备、存设置的函数（Face3Provider 的 saveSettings）
 * onLoad(deviceUUID)：从云端重读这台的设置（Face3Provider 的 loadSettings），点开时调一次
 * aiState：AI 会话的阶段（PREPARING / LISTENING / …，没有会话或已结束时不用给），召唤上之后显示在「召唤 AI」下面
 * aiOn / aiPending / aiStopping / aiQueued / onToggleAi：AI 的状态和开关。排队中显示为开、可点：关掉即取消排队
 */
export default function Face3Services({
  deviceUUID,
  onLoad,
  onSave,
  aiOn = false,
  aiPending = false,
  aiStopping = false,
  aiQueued = false,
  aiState,
  onToggleAi,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const { pro, textChat, aiReception: reception, loaded, canEdit } = useFace3Settings(deviceUUID);
  /* 读到了且这个账号不能改：开关不可点；还没读到时先放行，保存时由云端判定 */
  const locked = loaded && !canEdit;
  const save = (patch) => onSave?.(deviceUUID, patch);

  /* AI 会话未结束（含排队、正在退出）。AI 也可能从别的入口（如 AI 助手对话）启动，
     这时高级功能即使关着，入口也高亮、「召唤 AI」也显示状态并可以结束 */
  const aiLive = aiOn || aiQueued || aiStopping;
  const summonEnabled = pro || aiLive;
  /* 召唤上之后（含排队、正在退出）AI 到了哪一步 */
  let summonStatus = '';
  if (summonEnabled && aiQueued) summonStatus = t('face3.pro.stateQueued');
  else if (summonEnabled && (aiOn || aiStopping)) summonStatus = t(SUMMON_STATE_KEYS[aiState] || 'face3.pro.stateOn');
  const togglePro = () => {
    if (pro && aiOn) onToggleAi?.();
    save({ pro: !pro });
  };

  return (
    <>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorEl={buttonRef.current}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        marginThreshold={8}
        slotProps={{
          paper: {
            role: 'group',
            'aria-label': t('face3.pro.title'),
            /* 在画面框上、也可能盖到页面：两种外观下都用深色半透明，白字 */
            sx: {
              mt: '-4px',
              width: 270,
              p: '4px',
              borderRadius: '14px',
              color: '#FFFFFF',
              bgcolor: 'rgba(28,28,30,0.78)',
              backgroundImage: 'none',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              boxShadow: 'none',
            },
          },
        }}
      >
        {/* AI 正在开时先不让关 Pro（这时关不掉它）；正在停的不用管 */}
        <ServiceRow
          icon={<PremiumIcon />}
          label={t('face3.pro.title')}
          tag={t('face3.pro.paid')}
          on={pro}
          strong
          disabled={locked || (pro && aiPending && !aiStopping)}
          onToggle={togglePro}
        />
        <Box sx={{ mx: '10px', my: '2px', height: '1px', bgcolor: 'rgba(255,255,255,0.15)' }} />
        {/* 召唤 AI：行尾是按钮，结果写在按钮上；左边的名称不随状态变 */}
        <ServiceRow
          icon={<AiBotLineIcon />}
          label={t('face3.pro.summon')}
          desc={t('face3.pro.summonDesc')}
          status={summonStatus}
          check={pro}
          dim={!summonEnabled}
          action={
            <SummonButton
              on={summonEnabled && aiOn}
              pending={summonEnabled && aiPending}
              stopping={summonEnabled && aiStopping}
              queued={summonEnabled && aiQueued}
              disabled={!summonEnabled}
              onClick={guardPress(onToggleAi)}
            />
          }
        />
        {/* 文字对话：行尾的开关管画面上的对话显示还是隐藏（没点亮时对话本来就不显示，开关显示为关） */}
        <ServiceRow
          icon={<TextChatLineIcon />}
          label={t('face3.pro.textChat')}
          desc={t('face3.pro.textChatDesc')}
          check={pro}
          on={pro && textChat}
          disabled={!pro || locked}
          dim={!pro}
          onToggle={() => save({ textChat: !textChat })}
        />
        {/* AI 接待：只存这个设置，现在不影响行为 */}
        <ServiceRow
          icon={<ReceptionLineIcon />}
          label={t('face3.pro.ai')}
          desc={t('face3.pro.aiDesc')}
          check={pro}
          on={pro && reception}
          disabled={!pro || locked}
          dim={!pro}
          onToggle={() => save({ aiReception: !reception })}
        />
        <ServiceRow
          icon={<MultiViewLineIcon />}
          label={t('face3.pro.multiView')}
          desc={t('face3.pro.multiViewDesc')}
          check={pro}
          dim={!pro}
        />
      </Popover>
      <ButtonBase
        ref={buttonRef}
        onClick={() => {
          if (!open) onLoad?.(deviceUUID);
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-label={t('face3.pro.title')}
        aria-pressed={pro || aiLive}
        /* 画面左下角常有摄像头自己烙在画面里的台标，图标直接叠上去会看不出来：垫一块半透明深色圆底
           （与右上角的叉同一种），什么画面上都看得见 */
        sx={{
          ...frameButtonSx,
          borderRadius: '50%',
          bgcolor: 'rgba(0,0,0,0.45)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          '&:hover': { bgcolor: 'rgba(0,0,0,0.45)' },
        }}
      >
        <PremiumIcon />
      </ButtonBase>
    </>
  );
}
