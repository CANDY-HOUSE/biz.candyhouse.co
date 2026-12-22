import { appPromotion } from '@/services/appPromotion';
import { appDistributesApk, onNativeEvent, requestNative } from '@/services/appBridge';
import { guestDevices } from '@/services/guestDevices';
import { isGuestAppSession } from '@/services/appSession';
import { gConfig } from '@/constants/gConfig';
import { appEvent, appTabBarHeight } from '@/services/appNavigation';
import React, { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Avatar, Box, ButtonBase, Switch, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import EventNoteRoundedIcon from '@mui/icons-material/EventNoteRounded';
import ExtensionRoundedIcon from '@mui/icons-material/ExtensionRounded';
import NotificationsRoundedIcon from '@mui/icons-material/NotificationsRounded';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import StorefrontRoundedIcon from '@mui/icons-material/StorefrontRounded';
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded';
import { ios, hairline } from '@/theme/appHomeStyle';
import { setAppearance, useAppearance } from '@/theme/appearance';
import useAssistantControl from '@/hooks/useAssistantControl';
import { iosSwitchSx } from './SettingsGroup';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { QrCode } from '@mui/icons-material';
import { URLs } from '@/constants/URLs';
import { isStaffEmail } from '@/services/staffAccount';
import { PATHS } from '@/routes/manifest';
import ActionMenu, { ActionMenuItem } from './ActionMenu';
import { useBuildInfo } from './biz/layout/BuildInfoBar';

const appCardSx = { bgcolor: ios.card, borderRadius: ios.cardRadius, overflow: 'hidden' };

const appRowSx = {
  position: 'relative',
  width: '100%',
  minHeight: 56,
  justifyContent: 'flex-start',
  gap: '14px',
  pl: '16px',
  pr: '12px',
  py: '10px',
  transition: 'background-color 0.2s ease',
  '&:active': { bgcolor: ios.pressedCard },
  '&:not(:last-of-type)::after': {
    content: '""',
    position: 'absolute',
    left: 60,
    right: 0,
    bottom: 0,
    height: '1px',
    borderBottom: hairline,
  },
};

const AppRowIcon = ({ icon, iconBg }) => (
  <Box
    sx={{
      width: 30,
      height: 30,
      borderRadius: '8px',
      bgcolor: iconBg,
      color: '#fff',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      '& svg': { fontSize: 20 },
    }}
  >
    {icon}
  </Box>
);

const AppRow = ({ icon, iconBg, title, subtitle, dot, onClick }) => (
  <ButtonBase onClick={onClick} sx={appRowSx}>
    <AppRowIcon icon={icon} iconBg={iconBg} />
    <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Typography sx={{ fontSize: 17, color: ios.label }}>{title}</Typography>
        {dot && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#f44336', flexShrink: 0 }} />}
      </Box>
      {subtitle && <Typography sx={{ mt: '1px', fontSize: 13, color: ios.secondaryLabel }}>{subtitle}</Typography>}
    </Box>
    <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel, flexShrink: 0 }} />
  </ButtonBase>
);

const AppSwitchRow = ({ icon, iconBg, title, checked, onChange }) => (
  <Box
    component="label"
    sx={{ ...appRowSx, display: 'flex', alignItems: 'center', cursor: 'pointer', '&:active': {}, ...iosSwitchSx }}
  >
    <AppRowIcon icon={icon} iconBg={iconBg} />
    <Typography sx={{ flex: 1, minWidth: 0, fontSize: 17, color: ios.label }}>{title}</Typography>
    <Switch checked={checked} onChange={(event) => onChange(event.target.checked)} />
  </Box>
);

const AppActionRow = ({ title, color, onClick }) => (
  <ButtonBase
    onClick={onClick}
    sx={{
      ...appRowSx,
      justifyContent: 'center',
      '&:not(:last-of-type)::after': { ...appRowSx['&:not(:last-of-type)::after'], left: 16 },
    }}
  >
    <Typography sx={{ fontSize: 17, color }}>{title}</Typography>
  </ButtonBase>
);

const MobileMyHomepage = () => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const { gAuth, gStripe, gManageEmployee } = useContext(GlobalStateContext);
  const currentUserInfo = gManageEmployee.currentUserProfile;
  const [notificationEnabled, setNotificationEnabled] = useState(null);
  const activePromotion = useSyncExternalStore(appPromotion.subscribe, appPromotion.getSnapshot);
  const signedIn = gAuth.loginState === gConfig.loginState.login && !isGuestAppSession();
  const buildInfo = useBuildInfo();
  const [appVersion, setAppVersion] = useState(null); // { versionName, versionCode, display }
  const [hasGuestDevices, setHasGuestDevices] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState(null); // { title, onConfirm }
  const appearance = useAppearance();
  const appearanceRef = useAssistantControl('appearance', undefined, appearance, setAppearance);

  const { getCurrentUserInfo } = gManageEmployee;
  const { subUUID, isAnonymous, employeeEmail } = gStripe.customerInfo;
  useEffect(() => {
    const refresh = () => setHasGuestDevices(guestDevices().some((item) => !item.target));
    refresh();
    window.addEventListener('app-guest-devices', refresh);
    return () => window.removeEventListener('app-guest-devices', refresh);
  }, []);
  useEffect(() => {
    let active = true;
    // 讀 APP 版本、通知狀態與帳號資料：進頁面與回到前景都走這裡；失敗就保留上一次的值並提示
    const load = () => {
      requestNative('appVersion')
        .then(({ data }) => active && setAppVersion(data))
        .catch((error) => operationFailed('components/MobileMyHomepage.appVersion', error));
      requestNative('pushInfo')
        .then(({ data }) => active && setNotificationEnabled(Boolean(data.enabled)))
        .catch((error) => operationFailed('components/MobileMyHomepage.pushInfo', error));
      if (!isAnonymous) getCurrentUserInfo(undefined, true);
    };
    load();
    const unsubscribe = onNativeEvent(({ type }) => type === 'resume' && load());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [subUUID, isAnonymous, getCurrentUserInfo, operationFailed]);

  const handlePushPage = () => appEvent('app-navigate', PATHS.deviceNotify);

  const handleHeaderClick = () => {
    if (gStripe.customerInfo.isAnonymous) {
      handleLogin();
    } else {
      appEvent('app-navigate', PATHS.me);
    }
  };

  const handleLogin = () => appEvent('app-navigate', PATHS.login);

  // 确认后执行登出
  const doSignOut = async () => {
    // 登出完成後 handleSignout 會重新載入本頁
    const res = await new Promise((resolve) => gAuth.handleSignout(resolve));
    if (!res.success) operationFailed('components/MobileMyHomepage.doSignOut', res.error);
  };

  const handleLogout = () => setPendingConfirm({ title: t('setting.logout'), onConfirm: doSignOut });
  const handleDeleteAccount = () => setPendingConfirm({ title: t('setting.deleteAccount'), onConfirm: doSignOut });

  const handleShopClick = async () => {
    const targetUrl = activePromotion?.targetUrl || URLs.shop;
    if (activePromotion?.promotionId && activePromotion.visible) {
      // Finish the request before an external page replaces this WebView document.
      await appPromotion.markRead(activePromotion.promotionId, targetUrl).catch(() => {});
    }
    appEvent('app-navigate', targetUrl);
  };

  const openAppDownload = () => {
    let url = 'https://testflight.apple.com/join/Rok4GOFD';
    if (appDistributesApk) {
      url =
        'https://github.com/CANDY-HOUSE/SesameSDK_Android_with_DemoApp/releases/latest/download/Sesame_android_release.apk';
    }
    requestNative('external', { url }).catch((error) =>
      operationFailed('components/MobileMyHomepage.openAppDownload', error)
    );
  };

  // The versions at the foot of the page: the APP's (tap: its download page) and, under it, Biz's.
  const versionSx = { textAlign: 'center', fontSize: 13, color: ios.tertiaryLabel };
  const versions = (
    <>
      <Typography onClick={openAppDownload} sx={versionSx}>
        {appVersion?.display ?? ''}
      </Typography>
      <Typography sx={versionSx}>{buildInfo}</Typography>
    </>
  );

  const notificationText =
    notificationEnabled == null
      ? null
      : notificationEnabled
        ? t('setting.notificationEnabled')
        : t('setting.notificationDisabled');

  /* 没有要说明的内容、只是「做 / 不做」，所以是底部菜单而不是弹窗 */
  const confirmMenu = (
    <ActionMenu open={!!pendingConfirm} title={pendingConfirm?.title} onClose={() => setPendingConfirm(null)}>
      <ActionMenuItem
        danger
        onClick={() => {
          const confirm = pendingConfirm?.onConfirm;
          setPendingConfirm(null);
          confirm && confirm();
        }}
      >
        {t('bizui.common.confirm')}
      </ActionMenuItem>
    </ActionMenu>
  );

  const anonymous = gStripe.customerInfo.isAnonymous;
  const displayName = currentUserInfo.name || currentUserInfo.email;
  /* The APP shows the market entry to our own staff only; the browser version shows it to everyone. */
  const marketEntryVisible = isStaffEmail(currentUserInfo.email);
  return (
    <Box sx={{ px: '16px', pt: '8px', pb: '16px' }}>
      {/* Fills the first screen so, as before, logout and account deletion only show after scrolling. */}
      <Box
        sx={{
          minHeight: 'calc(var(--page-viewport-height) - 8px - env(safe-area-inset-bottom))',
          pb: `${appTabBarHeight}px`,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <ButtonBase
          onClick={handleHeaderClick}
          sx={{
            ...appCardSx,
            width: '100%',
            justifyContent: 'flex-start',
            gap: '16px',
            px: '16px',
            py: '16px',
            transition: 'background-color 0.2s ease',
            '&:active': { bgcolor: ios.pressedCard },
          }}
        >
          <Avatar
            sx={{
              width: 62,
              height: 62,
              background: 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)',
              color: '#fff',
              fontSize: 26,
              fontWeight: 600,
            }}
          >
            {anonymous || !displayName ? (
              <PersonOutlineIcon sx={{ fontSize: 34 }} />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
            <Typography
              sx={{
                fontSize: 22,
                fontWeight: 600,
                color: ios.label,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {anonymous ? t('setting.loginRegist') : displayName}
            </Typography>
            <Typography
              sx={{
                mt: '2px',
                fontSize: 15,
                color: ios.secondaryLabel,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {anonymous ? t('pages.sesameAccessControlDevice.index.Email') : currentUserInfo.email}
            </Typography>
          </Box>
          {anonymous ? (
            <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel, flexShrink: 0 }} />
          ) : (
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                bgcolor: ios.fill,
                color: ios.label,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <QrCode sx={{ fontSize: 22 }} />
            </Box>
          )}
        </ButtonBase>
        {/* What the user set up comes first (schedules), then how the APP behaves (notifications, shop, appearance).
            Schedules belong to an account, so a guest has none and gets no row. */}
        {!anonymous && (
          <Box sx={{ ...appCardSx, mt: '24px' }}>
            <AppRow
              icon={<EventNoteRoundedIcon />}
              iconBg="#FF9500"
              title={t('access.scheduleList')}
              onClick={() => appEvent('app-navigate', PATHS.scheduleList)}
            />
            {signedIn && employeeEmail && hasGuestDevices && (
              <AppRow
                icon={<PersonOutlineIcon />}
                iconBg="#007AFF"
                title={t('setting.transferGuestDevices')}
                onClick={() => appEvent('app-guest-transfer')}
              />
            )}
            {marketEntryVisible && (
              <AppRow
                icon={<ExtensionRoundedIcon />}
                iconBg="#34C759"
                title={t('market.title')}
                subtitle={t('market.entryDesc')}
                onClick={() => appEvent('app-navigate', PATHS.market)}
              />
            )}
          </Box>
        )}
        <Box sx={{ ...appCardSx, mt: '24px' }}>
          <AppRow
            icon={<NotificationsRoundedIcon />}
            iconBg="#FF3B30"
            title={t('setting.enableNotification')}
            subtitle={notificationText}
            onClick={handlePushPage}
          />
          <AppRow
            icon={<StorefrontRoundedIcon />}
            iconBg={ios.tint}
            title={t('setting.shop')}
            dot={activePromotion?.visible}
            onClick={handleShopClick}
          />
        </Box>
        <Box ref={appearanceRef} sx={{ ...appCardSx, mt: '24px' }}>
          <AppSwitchRow
            icon={<DarkModeRoundedIcon />}
            iconBg="#5856D6"
            title={t('setting.darkMode')}
            checked={appearance === 'dark'}
            onChange={(dark) => setAppearance(dark ? 'dark' : 'light')}
          />
        </Box>
        <Box sx={{ flexGrow: 1 }} />
        <Box sx={{ mt: '28px' }}>{versions}</Box>
      </Box>
      {signedIn && (
        <>
          <Box sx={{ height: '300px' }} />
          <Box sx={appCardSx}>
            <AppActionRow title={t('setting.logout')} color={ios.tint} onClick={handleLogout} />
            {gAuth.systemSignedIn && (
              <AppActionRow title={t('setting.logoutAll')} color={ios.red} onClick={gAuth.requestLogoutAll} />
            )}
          </Box>
          <Box sx={{ height: '800px' }} />
          <Box sx={appCardSx}>
            <AppActionRow title={t('setting.deleteAccount')} color={ios.red} onClick={handleDeleteAccount} />
          </Box>
        </>
      )}
      {confirmMenu}
    </Box>
  );
};

export default MobileMyHomepage;
