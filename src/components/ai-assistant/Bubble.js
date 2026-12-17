import { useEffect, useState } from 'react';
import { Box, ButtonBase, Dialog, Link, Typography } from '@mui/material';
import ImageRoundedIcon from '@mui/icons-material/ImageRounded';
import PlayCircleFilledRoundedIcon from '@mui/icons-material/PlayCircleFilledRounded';
import VideocamRoundedIcon from '@mui/icons-material/VideocamRounded';
import LinkifiedText from './LinkifiedText';

const BUBBLE_RADIUS = '18px';

export const bubbleSx = (mine) => ({
  alignSelf: mine ? 'flex-end' : 'flex-start',
  maxWidth: '82%',
  px: '14px',
  py: '8px',
  borderRadius: BUBBLE_RADIUS,
  ...(mine ? { borderBottomRightRadius: '6px' } : { borderBottomLeftRadius: '6px' }),
  bgcolor: mine ? 'primary.main' : 'action.selected',
  color: mine ? 'common.white' : 'text.primary',
  fontSize: 16,
  lineHeight: 1.4,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
});

const MEDIA_ICONS = { image: ImageRoundedIcon, video: VideocamRoundedIcon };

/* 媒体固定高度、宽度随比例：加载前后行高不变，对话记录的滚动位置不跳 */
const MEDIA_HEIGHT = 180;
const MEDIA_MAX_WIDTH = 240;
const MEDIA_RADIUS = '14px';

/**
 * 对话记录里的图片 / 视频原件（mediaUrl 是服务端给的短时签名链接）。
 * 图片懒加载、点开看大图；视频先显示可点的块，点了才加载。
 * 加载出错时调一次 onExpired(message)（重新取这一页的链接，resolve 为 true 表示换了新链接），仍出错就 onFailed()。
 */
function MediaView({ message, labels, onExpired, onFailed }) {
  const [retried, setRetried] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(false);
  const url = message.mediaUrl;
  const isVideo = message.media === 'video';

  const handleError = () => {
    if (retried || !onExpired) {
      onFailed();
      return;
    }
    setRetried(true);
    Promise.resolve()
      .then(() => onExpired(message))
      .then(
        (changed) => !changed && onFailed(),
        () => onFailed()
      );
  };

  const frameSx = {
    display: 'block',
    height: MEDIA_HEIGHT,
    maxWidth: MEDIA_MAX_WIDTH,
    borderRadius: MEDIA_RADIUS,
    overflow: 'hidden',
    bgcolor: 'action.hover',
  };

  if (isVideo) {
    if (!playing) {
      return (
        <ButtonBase
          onClick={() => setPlaying(true)}
          aria-label={labels.media?.play}
          sx={{
            ...frameSx,
            width: MEDIA_MAX_WIDTH,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            color: 'text.secondary',
            fontFamily: 'inherit',
            fontSize: 13,
          }}
        >
          <PlayCircleFilledRoundedIcon sx={{ fontSize: 44, color: 'text.primary', opacity: 0.75 }} />
          {labels.media?.video}
        </ButtonBase>
      );
    }
    return (
      <Box
        component="video"
        key={url}
        src={url}
        controls
        autoPlay
        playsInline
        preload="auto"
        onError={handleError}
        sx={{ ...frameSx, width: 'auto', bgcolor: 'common.black' }}
      />
    );
  }
  return (
    <>
      <ButtonBase onClick={() => setZoom(true)} aria-label={labels.media?.image} sx={{ ...frameSx, minWidth: 80 }}>
        <Box
          component="img"
          key={url}
          src={url}
          alt=""
          loading="lazy"
          onError={handleError}
          sx={{ display: 'block', height: MEDIA_HEIGHT, width: 'auto', maxWidth: MEDIA_MAX_WIDTH, objectFit: 'cover' }}
        />
      </ButtonBase>
      <Dialog
        open={zoom}
        onClose={() => setZoom(false)}
        maxWidth={false}
        PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', m: '16px' } }}
      >
        <Box
          component="img"
          src={url}
          alt=""
          onClick={() => setZoom(false)}
          sx={{
            display: 'block',
            maxWidth: 'calc(100vw - 32px)',
            maxHeight: 'calc(100vh - 32px)',
            borderRadius: MEDIA_RADIUS,
          }}
        />
      </Dialog>
    </>
  );
}

/**
 * 对话记录里居中的一行小字：日期分隔、「更早的消息」分隔
 * @param {{ children: React.ReactNode }} props
 */
/* 失败的一句：句子在前，错误码与底层给的原因（detail）原样附在括号里 */
export const withReason = (sentence, error) => {
  const reason = [error?.code, error?.detail].filter(Boolean).join(' ') || error?.message;
  if (!sentence) return reason;
  return reason ? `${sentence} (${reason})` : sentence;
};

export function CenterNote({ children }) {
  return (
    <Typography
      role="separator"
      sx={{
        alignSelf: 'center',
        py: '4px',
        fontSize: 12,
        lineHeight: 1.4,
        color: 'text.secondary',
        textAlign: 'center',
      }}
    >
      {children}
    </Typography>
  );
}

/** 气泡上方的渠道标注：12px 平台标志 + 名称，小号次要色，与气泡同侧 */
function ChannelTag({ channel, mine }) {
  const { Icon, color } = channel;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        mb: '3px',
        px: '6px',
        maxWidth: '82%',
        flexDirection: mine ? 'row-reverse' : 'row',
        fontSize: 12,
        lineHeight: 1.3,
        color: 'text.secondary',
      }}
    >
      {Icon && <Icon sx={{ fontSize: 12, color, flexShrink: 0 }} />}
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {channel.label}
      </Box>
    </Box>
  );
}

/**
 * 一条消息：用户在右、AI 在左；错误居中显示为红字。
 * message: { role: 'user' | 'assistant' | 'error', text?, media?: 'image' | 'video', mediaUrl?, code? }；
 * 只有送出對話時才使用 sendErrors。唯讀結果說明失敗時 text 為空字串，保留操作結果與錯誤原因。
 * media 是对话记录里用户发过的图片 / 视频，附言在 text。带 mediaUrl 时显示原件，没有或加载失败时显示标记
 * （视频失败时另给下载链接：部分浏览器放不了 iPhone 的 HEVC 视频）。
 * channel（可选）：{ label, Icon?, color? }，在气泡上方标出消息来自哪个渠道；不传时只有气泡。
 * onMediaExpired（可选）：原件加载出错时调用，见 MediaView。
 */
export default function Bubble({ message, labels, channel, onMediaExpired }) {
  const [mediaFailed, setMediaFailed] = useState(false);
  /* 换了新链接就重新显示原件 */
  useEffect(() => setMediaFailed(false), [message.mediaUrl]);

  if (message.role === 'error') {
    const description = message.text ?? labels.sendErrors?.[message.code];
    return (
      <Typography sx={{ alignSelf: 'center', maxWidth: '90%', fontSize: 13, color: 'error.main', textAlign: 'center' }}>
        {withReason(description || labels.errors?.[message.code], message)}
      </Typography>
    );
  }
  const MediaIcon = MEDIA_ICONS[message.media];
  const mine = message.role === 'user';
  const showOriginal = Boolean(message.media && message.mediaUrl && !mediaFailed);
  const showMarker = Boolean(message.media) && !showOriginal;
  const bubble =
    showMarker || message.text || message.href ? (
      <Box sx={bubbleSx(mine)}>
        {showMarker && (
          <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: 0.85 }}>
            {MediaIcon && <MediaIcon sx={{ fontSize: 18 }} />}
            {labels.media?.[message.media] ?? message.media}
            {message.media === 'video' && message.mediaUrl && (
              <Link
                href={message.mediaUrl}
                target="_blank"
                rel="noopener noreferrer"
                sx={{ ml: '4px', color: 'inherit', fontWeight: 600, textDecorationColor: 'currentColor' }}
              >
                {labels.media?.download}
              </Link>
            )}
          </Box>
        )}
        {message.href && (
          <Link href={message.href} target="_top" rel="noreferrer" sx={{ fontWeight: 600 }}>
            {labels.continueBiz?.(message.language) ?? 'Biz3'}
          </Link>
        )}
        {message.text && <LinkifiedText text={message.text} mine={mine} />}
      </Box>
    ) : null;
  if (!channel && !showOriginal) return bubble;
  /* 标注、原件与气泡紧贴：包成一列，列表的行间距只加在这一列外面 */
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
      {channel && <ChannelTag channel={channel} mine={mine} />}
      {showOriginal && (
        <Box sx={{ mb: bubble ? '4px' : 0 }}>
          <MediaView
            message={message}
            labels={labels}
            onExpired={onMediaExpired}
            onFailed={() => setMediaFailed(true)}
          />
        </Box>
      )}
      {bubble}
    </Box>
  );
}
