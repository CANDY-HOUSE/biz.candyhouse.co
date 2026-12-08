import React, { useState } from 'react';
import { Box, Link } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { CheckRow } from '@/components/biz/CheckTable';
import { SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { URLs } from '@constants/URLs';
import { ios } from '@/theme/appHomeStyle';

const PLANS = ['Free', 'Light', 'Pro', 'Business', 'Enterprise'];
const yen = (amount) => (amount ? amount.toLocaleString('ja-JP') : amount);

/* 换方案的弹窗：选月付还是年付，标题和「确定」在弹窗顶栏。clickSure(level, isYear, done)，done 结束顶栏的转圈 */
export const CmLevelUpdate = ({ clickSure, chooseLevel, curLevel, levelConfig }) => {
  const { t } = useTranslation();
  const [isYear, setIsYear] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const upgrade = chooseLevel > curLevel;
  const plan = PLANS[chooseLevel];
  const monthly = levelConfig[`${plan.toLowerCase()}_month`];
  const yearly = levelConfig[`${plan.toLowerCase()}_year`];
  useModalBar({
    title: t(upgrade ? 'admin.plan.upgradeTo' : 'admin.plan.downgradeTo', { name: plan }),
    confirmLabel: t('admin.plan.confirm'),
    busy: submitting,
    onConfirm: () => {
      setSubmitting(true);
      clickSure(chooseLevel, isYear, () => setSubmitting(false));
    },
  });
  return (
    <Box>
      <Box role="radiogroup" sx={sheetCardSx}>
        <CheckRow
          single
          on={!isYear}
          disabled={submitting}
          onClick={() => setIsYear(false)}
          title={t('admin.plan.monthly')}
          note={t('admin.plan.price', { price: yen(monthly) })}
        />
        <CheckRow
          single
          on={isYear}
          disabled={submitting}
          onClick={() => setIsYear(true)}
          title={
            <>
              {t('admin.plan.yearly')}
              <Box
                component="span"
                sx={{
                  ml: '8px',
                  px: '8px',
                  py: '2px',
                  borderRadius: '10px',
                  fontSize: 12,
                  fontWeight: 600,
                  color: ios.red,
                  bgcolor: ios.redFill,
                }}
              >
                {t('admin.plan.yearlySaving', { amount: yen(monthly * 12 - yearly) })}
              </Box>
            </>
          }
          note={t('admin.plan.yearlyPrice', { price: yen(yearly), monthly: yen(yearly / 12) })}
        />
      </Box>
      <SheetNote>
        {t(upgrade ? 'admin.plan.upgradeNote' : 'admin.plan.downgradeNote')}
        <br />
        {t('admin.plan.taxNote')}
        <br />
        {t('admin.plan.detailsPrefix')}
        <Link href={URLs.plans} target="_blank" color="inherit" sx={{ display: 'inline' }}>
          {t('admin.plan.detailsLink')}
        </Link>
      </SheetNote>
    </Box>
  );
};
