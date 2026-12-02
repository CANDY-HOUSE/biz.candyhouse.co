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
 * 一条消息：用户在右、AI 在左；错误居中显示为红字。
 * message: { role: 'user' | 'assistant' | 'error', text?, media?: 'image' | 'video', code? }；
 * media 是对话记录里用户发过的图片 / 视频（只有标记，没有内容），附言在 text。
 */
export default function Bubble({ message, labels }) {
  if (message.role === 'error') {
    return (
      <Typography sx={{ alignSelf: 'center', maxWidth: '90%', fontSize: 13, color: 'error.main', textAlign: 'center' }}>
        {labels.errors?.[message.code] ?? labels.errors?.INTERNAL_ERROR}
      </Typography>
    );
  }
  const MediaIcon = MEDIA_ICONS[message.media];
  const mine = message.role === 'user';
  return (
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
}
