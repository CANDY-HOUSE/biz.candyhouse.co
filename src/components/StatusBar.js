import { Box } from '@mui/material';
import { appTopBarHeight } from '@/services/appNavigation';

/** 「现在连不上」的状态条：紧贴页面标题栏下面的一整条，连上后由调用方不再渲染。蓝牙用 BleStatusBar。
 *  标题栏在滚动区域外面时 top 传 0。 */
export default function StatusBar({ text, top = appTopBarHeight }) {
  if (!text) return null;
  return (
    <Box
      role="status"
      sx={{
        bgcolor: '#993434',
        color: '#fff',
        minHeight: 53,
        boxSizing: 'border-box',
        width: '100%',
        flexShrink: 0,
        position: 'sticky',
        top,
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        px: '17px',
        py: '8px',
        fontSize: 17,
      }}
    >
      {text}
    </Box>
  );
}
