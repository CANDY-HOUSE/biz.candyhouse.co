import { useRef, useState } from 'react';
import { Box, ButtonBase } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import BackButton from '@/components/BackButton';
import { circleButtonSx, ios } from '@/theme/appHomeStyle';
import { appRouteInfo, appTabHeaderSx, appTabTopBarHeight, appTopBarHeight } from '@/services/appNavigation';
import { ContactIcon, CubeIcon, ScanIcon } from './appIcons';
import AppPlusMenu from './AppPlusMenu';
import { PATHS } from '@/routes/manifest';

const appEvent = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));

/** Long press, as on the former native toolbar; a move or early release cancels it. */
function useLongPress(action, delay = 500) {
  const timer = useRef(null);
  const start = useRef(null);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onPointerDown: (event) => {
      start.current = { x: event.clientX, y: event.clientY };
      cancel();
      timer.current = setTimeout(() => {
        timer.current = null;
        action();
      }, delay);
    },
    onPointerMove: (event) => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (event) => event.preventDefault(),
  };
}

/** App header row: + menu on tab pages, back on child pages without their own header. */
export default function AppTopBar() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const anchor = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const route = appRouteInfo(pathname);
  const internalTest = useLongPress(() => appEvent('app-internal-test'));
  if (route.pageHeader) return null;
  const items = [
    ['appHome.addNewDevice', CubeIcon, () => appEvent('app-navigate', PATHS.appRegister)],
    ['appHome.scanQrCode', ScanIcon, () => appEvent('app-scan-qr')],
    ['appHome.addContacts', ContactIcon, () => appEvent('app-navigate', PATHS.contactAdd)],
  ];
  return (
    <Box
      component="header"
      sx={
        route.tab
          ? {
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 1100,
              height: appTabTopBarHeight,
              ...appTabHeaderSx,
            }
          : {
              position: 'sticky',
              top: 0,
              zIndex: 1100,
              flexShrink: 0,
              height: appTopBarHeight,
              bgcolor: route.grouped ? ios.background : 'background.default',
            }
      }
    >
      {!route.tab && (
        <BackButton
          aria-label={t('peripheral.back')}
          onClick={() => appEvent('app-back')}
          sx={{ height: '100%', justifyContent: 'flex-start' }}
        />
      )}
      {pathname === '/' && (
        <Box
          {...internalTest}
          sx={{ position: 'absolute', top: 0, bottom: 0, left: '50%', width: 120, transform: 'translateX(-50%)' }}
        />
      )}
      {route.tab && (
        <ButtonBase
          ref={anchor}
          disableRipple
          aria-label={t('appHome.addNewDevice')}
          onClick={() => setMenuOpen(true)}
          sx={{ ...circleButtonSx, position: 'absolute', right: 16, top: 8 }}
        >
          <AddIcon />
        </ButtonBase>
      )}
      <AppPlusMenu
        open={menuOpen && route.tab}
        anchorEl={anchor.current}
        onClose={() => setMenuOpen(false)}
        items={items.map(([label, Icon, onClick]) => ({
          label: t(label),
          icon: <Icon size={20} color={ios.label} />,
          onClick,
        }))}
      />
    </Box>
  );
}
