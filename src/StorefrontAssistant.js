import { useCallback, useMemo } from 'react';
import { CssBaseline, GlobalStyles, ThemeProvider } from '@mui/material';
import './i18n';
import AiAssistant from '@/components/ai-assistant';
import useAiAssistantContent from '@/hooks/useAiAssistantContent';
import { themeFor } from '@/theme/theme';
import { useAppearance } from '@/theme/appearance';
import storefrontTransport from '@/services/storefrontTransport';

export default function StorefrontAssistant({ store, origin }) {
  const reportLayout = useCallback(
    (center) => window.parent.postMessage({ type: 'biz-chat:layout', center }, origin),
    [origin]
  );
  const appearance = useAppearance();
  const { labels, links } = useAiAssistantContent();
  const transport = useMemo(() => storefrontTransport(store), [store]);

  return (
    <ThemeProvider theme={themeFor(appearance)}>
      <CssBaseline />
      <GlobalStyles
        styles={{
          // 只在控件上应用外观。根元素与店铺配色不同时，浏览器会给透明 iframe 铺上不透明的底色。
          html: { colorScheme: 'normal !important' },
          body: {
            colorScheme: appearance,
            backgroundColor: 'transparent',
            letterSpacing: '0.02rem',
          },
        }}
      />
      <AiAssistant labels={labels} links={links} transport={transport} onFabLayout={reportLayout} />
    </ThemeProvider>
  );
}
