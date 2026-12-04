import { Box, Typography } from '@mui/material';
import ImageRoundedIcon from '@mui/icons-material/ImageRounded';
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

/**
 * 对话记录里居中的一行小字：日期分隔、「更早的消息」分隔
 * @param {{ children: React.ReactNode }} props
 */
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
 * message: { role: 'user' | 'assistant' | 'error', text?, media?: 'image' | 'video', code? }；
 * media 是对话记录里用户发过的图片 / 视频（只有标记，没有内容），附言在 text。
 * channel（可选）：{ label, Icon?, color? }，在气泡上方标出消息来自哪个渠道；不传时只有气泡。
 */
export default function Bubble({ message, labels, channel }) {
  if (message.role === 'error') {
    return (
      <Typography sx={{ alignSelf: 'center', maxWidth: '90%', fontSize: 13, color: 'error.main', textAlign: 'center' }}>
        {labels.errors?.[message.code] ?? labels.errors?.INTERNAL_ERROR}
      </Typography>
    );
  }
  const MediaIcon = MEDIA_ICONS[message.media];
  const mine = message.role === 'user';
  const bubble = (
    <Box sx={bubbleSx(mine)}>
      {message.media && (
        <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: 0.85 }}>
          {MediaIcon && <MediaIcon sx={{ fontSize: 18 }} />}
          {labels.media?.[message.media] ?? message.media}
        </Box>
      )}
      {message.text && <LinkifiedText text={message.text} mine={mine} />}
    </Box>
  );
  if (!channel) return bubble;
  /* 标注紧贴气泡：两者包成一列，列表的行间距只加在这一列外面 */
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
      <ChannelTag channel={channel} mine={mine} />
      {bubble}
    </Box>
  );
}
