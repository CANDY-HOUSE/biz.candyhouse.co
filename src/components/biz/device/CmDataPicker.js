import DatePicker, { registerLocale } from 'react-datepicker';
import { shift } from '@floating-ui/react';
import { enUS, ja, zhCN, zhTW } from 'date-fns/locale';
import { Box, ButtonBase, Typography } from '@mui/material';
import React, { forwardRef, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ios } from '@/theme/appHomeStyle';

registerLocale('ja', ja);
registerLocale('en', enUS);
registerLocale('zh-CN', zhCN);
registerLocale('zh-TW', zhTW);

const HALF_HOUR = 1800000;
/* 日历比手机屏窄不了多少：靠边放不下时往回挪，整张留在屏内 */
const keepOnScreen = [shift({ padding: 8 })];
/* 放在弹窗里时日历比弹窗大：固定定位才不会被弹窗裁掉 */
const floatAboveSheet = { strategy: 'fixed' };

/* 选好的日期时间：灰底圆角的一小块，点了弹出日历（日历的样子在 styles/global.css） */
const DatePill = forwardRef(({ value, onClick }, ref) => (
  <ButtonBase
    ref={ref}
    onClick={onClick}
    sx={{
      minHeight: 34,
      px: '12px',
      borderRadius: '8px',
      bgcolor: ios.fill,
      fontSize: 16,
      color: ios.label,
      whiteSpace: 'nowrap',
      '&:active': { opacity: 0.4 },
    }}
  >
    {value}
  </ButtonBase>
));
DatePill.displayName = 'DatePill';

function DateField({ label, ...picker }) {
  const { t, i18n } = useTranslation();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <Typography sx={{ fontSize: 16, color: ios.label, whiteSpace: 'nowrap' }}>{label}</Typography>
      <DatePicker
        showTimeSelect
        locale={i18n.language}
        dateFormat="yyyy/MM/dd HH:mm"
        timeCaption={t('bizui.datePicker.time')}
        popperPlacement="top-start"
        popperModifiers={keepOnScreen}
        popperProps={floatAboveSheet}
        customInput={<DatePill />}
        {...picker}
      />
    </Box>
  );
}

/* 一段有效时间：开始、结束各一格，放不下一行时结束换到下一行。callTime(start, end)：选的时间变了就告诉页面 */
export const CmDataPicker = ({ callTime }) => {
  const { t } = useTranslation();
  const [startDate, setStartDate] = useState(new Date());
  const [endDate, setEndDate] = useState(new Date(Date.now() + HALF_HOUR));

  useEffect(() => {
    if (callTime) callTime(startDate, endDate);
  }, [startDate, endDate]);

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px' }}>
      <DateField
        label={t('bizui.datePicker.start')}
        selected={startDate}
        minDate={new Date()}
        filterTime={(time) => Date.now() < time.getTime()}
        onChange={(date) => {
          const start = date < new Date() ? new Date() : date;
          setStartDate(start);
          setEndDate(new Date(start.getTime() + HALF_HOUR));
        }}
      />
      <DateField
        label={t('bizui.datePicker.end')}
        selected={endDate}
        minDate={startDate}
        filterTime={(time) => startDate.getTime() < time.getTime()}
        onChange={(date) => setEndDate(date < startDate ? new Date(startDate.getTime() + HALF_HOUR) : date)}
      />
    </Box>
  );
};
