import { Box, Typography, Stack } from '@mui/material';
import React from 'react';
import { gUtils } from '@/utils/gUtils';
import { gConfig } from '@constants/gConfig';
import { useTranslation } from 'react-i18next';
import { hoverSx, ios } from '@/theme/appHomeStyle';

const CfpContentCount = ({ count, onClick, name, isShow = true }) => {
  return (
    <>
      {isShow && (
        <Box
          sx={{
            width: '100%',
            minWidth: 0,
            borderRadius: ios.cardRadius,
            bgcolor: ios.background,
            p: '14px 16px',
            flexDirection: 'column',
            display: 'flex',
            alignItems: 'baseline',
            cursor: 'pointer',
            transition: `transform 0.2s ${ios.spring}`,
            ...hoverSx({ bgcolor: ios.pressedCard }),
            '&:active': { transform: 'scale(0.97)' },
          }}
          onClick={onClick}
        >
          <Typography sx={{ fontSize: 15, lineHeight: '22px', color: ios.secondaryLabel }}>{name}</Typography>

          <Box sx={{ display: 'flex' }}>
            <Typography
              sx={{
                fontSize: typeof count === 'string' ? 20 : 44,
                lineHeight: '52px',
                fontWeight: 600,
                color: ios.label,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {count}
            </Typography>
          </Box>
        </Box>
      )}
    </>
  );
};
export default function CfpContent({ cc, pc, fc, faceCount, palmCount, call, model, isMobile = false }) {
  const { t } = useTranslation(); // i18n
  return (
    <>
      <Box sx={{ p: 2 }}>
        <Typography sx={{ fontSize: 17, fontWeight: 600, lineHeight: '31px', color: ios.label }}>
          {t('deviceDetail.credentials')}
        </Typography>

        <Stack direction={isMobile ? 'column' : 'row'} spacing={1.5} sx={{ pt: '10px' }}>
          <CfpContentCount
            count={cc}
            name={t('accessCtl.auth.card')}
            onClick={() => call(gConfig.sesameTouchProAuthType.card)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.card)}
          />
          <CfpContentCount
            count={pc}
            name={t('accessCtl.auth.password')}
            onClick={() => call(gConfig.sesameTouchProAuthType.password)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.password)}
          />
          <CfpContentCount
            count={fc ?? t('bizui.credential.comingSoon')}
            name={t('accessCtl.auth.fingerprint')}
            onClick={() => call(gConfig.sesameTouchProAuthType.finger)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.finger)}
          />
          <CfpContentCount
            count={faceCount ?? t('bizui.credential.comingSoon')}
            name={t('accessCtl.auth.face')}
            onClick={() => call(gConfig.sesameTouchProAuthType.face)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.face)}
          />
          <CfpContentCount
            count={palmCount ?? t('bizui.credential.comingSoon')}
            name={t('accessCtl.auth.palm')}
            onClick={() => call(gConfig.sesameTouchProAuthType.palm)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.palm)}
          />
          {/* <CfpContentCount
            count={fc}
            name="指紋数"
            onClick={() => call(gConfig.sesameTouchProAuthType.finger)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.finger)}
            number={fpCount}
          />
          /*
          <CfpContentCount
            count={faceCount}
            name="人脸"
            onClick={() => call(gConfig.sesameTouchProAuthType.face)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.face)}
            number={pwCount}
          />
          <CfpContentCount
            count={palmCount}
            name="手掌"
            onClick={() => call(gConfig.sesameTouchProAuthType.palm)}
            isShow={gUtils.isShowType(model, gConfig.sesameTouchProAuthType.palm)}
            number={pwCount}
          /> */}
        </Stack>
      </Box>
    </>
  );
}
