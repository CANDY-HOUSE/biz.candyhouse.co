import { Avatar, List, ListItem, Typography, Box, Collapse } from '@mui/material';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Buffer } from 'buffer';
import EditableText from '@/components/EditableText';
import { biz3utils } from '@/utils/biz3utils';
import MobileQRCodeDialog from '@/components/MobileQRCodeDialog';
import { useTranslation } from 'react-i18next';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import DisclosureChevron from '@/components/DisclosureChevron';
import StorefrontRoundedIcon from '@mui/icons-material/StorefrontRounded';
import ExtensionRoundedIcon from '@mui/icons-material/ExtensionRounded';
import { isAppHome } from '@/services/deviceService';
import { webPromotion } from '@/services/appPromotion';
import { URLs } from '@/constants/URLs';
import { ios, hoverSx, hairline } from '@/theme/appHomeStyle';
import { PATHS } from '@/routes/manifest';
import { appEvent } from '@/services/appNavigation';
import useAssistantControl from '@/hooks/useAssistantControl';

const cardSx = { bgcolor: ios.card, borderRadius: ios.cardRadius, overflow: 'hidden' };
const rowSx = {
  display: 'flex',
  alignItems: 'center',
  minHeight: 52,
  px: '20px',
  gap: '12px',
  cursor: 'pointer',
  position: 'relative',
};

const Me = () => {
  const { gStripe, gManageEmployee } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const [currentUserInfo, setCurrentUserInfo] = useState(null);
  const [dataURL, setDataURL] = useState('');
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const location = useLocation();
  const [loginsOpen, setLoginsOpen] = useState(Boolean(location.state?.loginsOpen));
  useEffect(() => {
    if (location.state?.loginsOpen) setLoginsOpen(true);
  }, [location.key, location.state]);
  const [promotion, setPromotion] = useState(null);
  const qrCodeURL = biz3utils.generateUserQRCodeBySubUUID(gStripe.customerInfo.subUUID);
  const { t } = useTranslation();

  const fetchCurrentUserInfo = async () => {
    gManageEmployee.getCurrentUserInfo((res) => {
      if (res.success) setCurrentUserInfo(res.data);
    });
  };

  const getLoginValue = (login, key) => {
    const found = (login || []).find((item) => item && key in item);
    return found ? found[key] : undefined;
  };

  const recentLogins = (currentUserInfo?.recentLogins || [])
    .map((item) => JSON.parse(item))
    .sort((a, b) => new Date(getLoginValue(b, 'collectedAt')) - new Date(getLoginValue(a, 'collectedAt')));

  const openLoginDetail = (login) => {
    // 将单键对象数组合并成一个对象，复用 env-snapshot 详情页
    const data = Buffer.from(JSON.stringify(login), 'utf8').toString('base64');
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: { loginsOpen } });
    biz3utils.openEnvSnapshot(data, navigate);
  };

  const saveName = (newValue, callback) => {
    gManageEmployee.updateCurrentUserName(newValue, (res) => {
      callback(res.success, res);
      if (res.success) {
        setCurrentUserInfo((prev) => ({ ...prev, name: newValue }));
        appEvent('app-refresh');
      }
    });
  };

  const qrDialog = (
    <MobileQRCodeDialog
      open={qrDialogOpen}
      qrCodeUrl={dataURL}
      userName={currentUserInfo?.name || gStripe.customerInfo.employeeName}
      onClose={() => setQrDialogOpen(false)}
    />
  );

  useEffect(() => {
    fetchCurrentUserInfo();
    biz3utils.writeQrcode(qrCodeURL, (ins) => {
      const url = ins.toDataURL(10, 0);
      setDataURL(url);
    });
  }, []);

  useEffect(() => {
    if (isAppHome) return;
    webPromotion
      .get()
      .then(setPromotion)
      .catch(() => {});
  }, []);

  const openPromotion = () => {
    const targetUrl = promotion?.targetUrl || URLs.shop;
    window.open(targetUrl, '_blank');
    if (promotion?.visible) {
      setPromotion({ ...promotion, visible: false });
      webPromotion.markRead(promotion.promotionId, targetUrl).catch(() => {});
    }
  };

  const displayName = currentUserInfo?.name || currentUserInfo?.email || '';
  const latestLogin = recentLogins[0];
  const loginHistoryRef = useAssistantControl(latestLogin && 'loginHistory');
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '340px minmax(0, 1fr)' },
        alignItems: 'start',
        gap: '16px',
        px: '16px',
        pt: '8px',
        pb: '24px',
      }}
    >
      <Box
        sx={{
          ...cardSx,
          px: '24px',
          pt: '32px',
          pb: '20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          position: { md: 'sticky' },
          top: { md: 'calc(var(--page-header-offset) + 12px)' },
        }}
      >
        <Avatar
          sx={{
            width: 84,
            height: 84,
            fontSize: 34,
            fontWeight: 600,
            color: '#fff',
            background: 'linear-gradient(180deg, #A5ABB8 0%, #858994 100%)',
          }}
        >
          {displayName.charAt(0).toUpperCase()}
        </Avatar>
        <Box sx={{ mt: '14px', maxWidth: '100%' }}>
          <EditableText
            assistantTarget={currentUserInfo && 'profileName'}
            style={{ fontSize: '22px', fontWeight: 700, lineHeight: '30px' }}
            initialValue={displayName}
            onSave={saveName}
          />
        </Box>
        <Typography sx={{ mt: '2px', fontSize: 15, color: ios.secondaryLabel, wordBreak: 'break-all' }}>
          {currentUserInfo?.email}
        </Typography>
        <Box
          component="img"
          src={dataURL}
          alt={t('deviceMember.qr')}
          onClick={() => setQrDialogOpen(true)}
          sx={{
            mt: '24px',
            width: 168,
            height: 168,
            p: '10px',
            borderRadius: '14px',
            border: `0.5px solid ${ios.separator}`,
            cursor: 'pointer',
          }}
        />
        <Typography sx={{ mt: '8px', fontSize: 13, color: ios.secondaryLabel }}>{t('deviceMember.qr')}</Typography>
        <Box sx={{ mt: '20px', pt: '14px', width: '100%', borderTop: hairline }}>
          <Typography sx={{ fontSize: 12, color: ios.secondaryLabel }}>sub UUID</Typography>
          <Typography sx={{ mt: '2px', fontSize: 13, color: ios.label, wordBreak: 'break-all', userSelect: 'all' }}>
            {currentUserInfo?.sub}
          </Typography>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
        {!isAppHome && (
          <Box sx={cardSx}>
            <Box
              onClick={openPromotion}
              sx={{
                ...rowSx,
                '&:active': { bgcolor: ios.pressed },
                ...hoverSx({ bgcolor: ios.pressed }),
              }}
            >
              <Box
                sx={{
                  width: 30,
                  height: 30,
                  borderRadius: '8px',
                  bgcolor: ios.tint,
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <StorefrontRoundedIcon sx={{ fontSize: 20 }} />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Typography sx={{ fontSize: 16, color: ios.label }}>{t('setting.shop')}</Typography>
                {promotion?.visible && (
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#f44336', flexShrink: 0 }} />
                )}
              </Box>
              <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel, flexShrink: 0 }} />
            </Box>
            {gStripe.customerInfo.isAnonymous === false && (
              <Box
                onClick={() => navigate(PATHS.market)}
                sx={{
                  ...rowSx,
                  minHeight: 60,
                  borderTop: hairline,
                  '&:active': { bgcolor: ios.pressed },
                  ...hoverSx({ bgcolor: ios.pressed }),
                }}
              >
                <Box
                  sx={{
                    width: 30,
                    height: 30,
                    borderRadius: '8px',
                    bgcolor: '#34C759',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <ExtensionRoundedIcon sx={{ fontSize: 20 }} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 16, color: ios.label }}>{t('market.title')}</Typography>
                  <Typography sx={{ fontSize: 13, color: ios.secondaryLabel }}>{t('market.entryDesc')}</Typography>
                </Box>
                <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel, flexShrink: 0 }} />
              </Box>
            )}
          </Box>
        )}
        {latestLogin && (
          <Box sx={cardSx}>
            <Box
              ref={loginHistoryRef}
              onClick={() => setLoginsOpen(!loginsOpen)}
              sx={{
                ...rowSx,
                minHeight: 64,
                '&:active': { bgcolor: ios.pressed },
                ...hoverSx({ bgcolor: ios.pressed }),
              }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 16, color: ios.label }}>{t('envSnapshot.loginDevices')}</Typography>
                <Typography
                  sx={{
                    mt: '2px',
                    fontSize: 13,
                    color: ios.secondaryLabel,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {`${getLoginValue(latestLogin, 'model')} · ${getLoginValue(latestLogin, 'collectedAt')}`}
                </Typography>
              </Box>
              <Typography sx={{ fontSize: 15, color: ios.secondaryLabel }}>{recentLogins.length}</Typography>
              <DisclosureChevron open={loginsOpen} />
            </Box>
            <Collapse in={loginsOpen} unmountOnExit>
              <List disablePadding sx={{ borderTop: hairline }}>
                {recentLogins.map((login, index) => (
                  <ListItem
                    key={index}
                    onClick={() => openLoginDetail(login)}
                    sx={{
                      ...rowSx,
                      '&:active': { bgcolor: ios.pressed },
                      ...hoverSx({ bgcolor: ios.pressed }),
                      '&:not(:last-of-type)::after': {
                        content: '""',
                        position: 'absolute',
                        left: 20,
                        right: 0,
                        bottom: 0,
                        height: '1px',
                        borderBottom: hairline,
                      },
                    }}
                  >
                    <Typography sx={{ flex: 1, minWidth: 0, fontSize: 15, color: ios.label }}>
                      {getLoginValue(login, 'model')}
                    </Typography>
                    <Typography sx={{ fontSize: 13, color: ios.secondaryLabel, whiteSpace: 'nowrap' }}>
                      {getLoginValue(login, 'collectedAt')}
                    </Typography>
                    <KeyboardArrowRightIcon sx={{ fontSize: 20, color: ios.tertiaryLabel, flexShrink: 0 }} />
                  </ListItem>
                ))}
              </List>
            </Collapse>
          </Box>
        )}
      </Box>
      {qrDialog}
    </Box>
  );
};

export default Me;
