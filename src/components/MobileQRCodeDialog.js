import React, { useState } from 'react';
import { Box, Dialog, ListItem, ListItemText, Switch, Typography } from '@mui/material';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import { useTranslation } from 'react-i18next';
import siteIcon from '@assets/site-icon.png';
import { hairline, ios } from '@/theme/appHomeStyle';
import { groupCardSx, groupedRowsSx, rowSeparatorSx } from './SettingsGroup';

/* 屏幕再窄二维码也不超出去；Face3 的摄像头无法调焦，小了扫码困难，所以给到这么大 */
const QR_SIZE = { xs: 'min(320px, calc(100vw - 96px))', md: 380 };
const noSelect = { pointerEvents: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' };

/**
 * 一张二维码，全项目同一个样子：名称、白底圆角卡片里的二维码（正中是 logo）、两行说明，下面一组设置行。
 * 钥匙分享（整页）、成员列表里的访客钥匙、Hub 的 Matter 配对码、「把我加到联系人」都用它。
 *
 * fullScreen：铺在页面里（分组背景）；否则是居中的弹窗
 * userName：最上面的名称；title / subtitle：二维码下面的两行说明（都有默认值；title 不要再重复名称）
 * onEncryptChange：给了就多一行「加密，10 分钟内有效」的开关（默认开）
 * children：加在那一组设置行最前面的行（如钥匙分享页的「角色与权限」）
 */
const MobileQRCodeDialog = ({
  open,
  onClose,
  userName,
  qrCodeUrl,
  title,
  subtitle = '',
  fullScreen = false,
  onEncryptChange,
  children,
}) => {
  const { t } = useTranslation();
  const [encrypted, setEncrypted] = useState(true);
  title = title || t('manage.qrDialog.addMeToContacts');
  subtitle = subtitle || t('pages.sesameAccessControlDevice.index.AddDeviceKeyByScanHint');

  const content = (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', px: '16px', textAlign: 'center' }}>
      <Typography sx={{ mb: '20px', fontSize: 22, fontWeight: 700, lineHeight: '28px', color: ios.label }}>
        {userName}
      </Typography>
      {/* 二维码要白底才扫得出来：深色外观下这张卡片也是白的 */}
      <Box
        sx={{
          position: 'relative',
          p: '16px',
          borderRadius: ios.cardRadius,
          bgcolor: '#FFFFFF',
          boxShadow: '0 8px 30px rgba(0,0,0,0.08)',
        }}
      >
        <Box
          component="img"
          src={qrCodeUrl || undefined}
          alt="QR Code"
          draggable={false}
          sx={{
            display: 'block',
            width: QR_SIZE,
            height: QR_SIZE,
            visibility: qrCodeUrl ? 'visible' : 'hidden',
            ...noSelect,
          }}
        />
        <Box
          sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: { xs: 56, md: 64 },
            height: { xs: 56, md: 64 },
            p: 1,
            boxSizing: 'border-box',
            borderRadius: '50%',
            bgcolor: '#FFFFFF',
            boxShadow: '0 2px 10px rgba(0,0,0,0.12)',
            display: qrCodeUrl ? 'flex' : 'none',
          }}
        >
          <Box
            component="img"
            src={siteIcon}
            alt=""
            draggable={false}
            sx={{ width: '100%', height: '100%', objectFit: 'contain', ...noSelect }}
          />
        </Box>
      </Box>
      <Typography sx={{ mt: '20px', fontSize: 17, lineHeight: '22px', color: ios.label }}>{title}</Typography>
      <Typography sx={{ mt: '4px', fontSize: 13, lineHeight: '18px', color: ios.secondaryLabel }}>
        {subtitle}
      </Typography>
      {(children || onEncryptChange) && (
        <Box
          sx={{
            ...groupCardSx,
            ...groupedRowsSx,
            ...rowSeparatorSx,
            alignSelf: 'stretch',
            mt: '24px',
            textAlign: 'left',
          }}
        >
          {children}
          {onEncryptChange && (
            <ListItem sx={{ gap: '12px' }}>
              <VerifiedUserIcon
                sx={{ flexShrink: 0, color: encrypted ? '#34C759' : ios.tertiaryLabel, transition: 'color 0.2s' }}
              />
              <ListItemText primary={t('deviceMember.qrEncrypted')} />
              <Switch
                disableRipple
                checked={encrypted}
                onChange={(event) => {
                  setEncrypted(event.target.checked);
                  onEncryptChange(event);
                }}
                inputProps={{ 'aria-label': t('deviceMember.qrEncrypted') }}
              />
            </ListItem>
          )}
        </Box>
      )}
    </Box>
  );

  if (fullScreen) return <Box sx={{ width: '100%', maxWidth: 560, mx: 'auto', pt: '8px', pb: '32px' }}>{content}</Box>;

  return (
    <Dialog
      open={Boolean(open)}
      onClose={onClose}
      maxWidth="sm"
      PaperProps={{
        sx: {
          m: '16px',
          py: '28px',
          borderRadius: ios.cardRadius,
          bgcolor: ios.background,
          backgroundImage: 'none',
          /* 深色外观下底色与遮罩都是黑的，描一圈细线才看得出弹窗的边 */
          border: hairline,
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
        },
      }}
    >
      {content}
    </Dialog>
  );
};

export default MobileQRCodeDialog;
