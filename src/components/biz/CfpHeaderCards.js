import { Box, Switch, Typography } from '@mui/material';
import { iosSwitchSx } from '@/components/SettingsGroup';
import { SheetNote, sheetCardSx, useModalBar } from '@/components/Sheet';
import { ios } from '@/theme/appHomeStyle';
import { gUtils } from '@/utils/gUtils';
import CSVHandler from './device/CSVHandler';
import { Cfpupload } from './device/CfpUpload';

/* 「新增卡片 / 新增暗证番号」弹窗的内容：一个开关让读卡机进入录入，关着时下面写怎么录，开着时列出录到的每一条（等着起名）。
 * data: { title 弹窗的标题, h2 开关的名字, b2t 怎么录 }。
 * reading：读卡机报它在录入。开关只跟着它变；点开关只是请页面去发指令（goSet）。
 * disabled：还没有可用的读卡机，开关按不了并显示为关。children：放在开关上面的东西（选读卡机）。 */
const CfpheaderCards = ({
  data,
  mdatas,
  addCard,
  goSet,
  isBindMm = true,
  csvData,
  isShowCsv = true,
  csvTemplate = 'cards',
  tagTitle,
  id = 'cardID',
  csvLoading,
  disabled = false,
  children,
  reading: reported = false,
}) => {
  const reading = reported && !disabled;
  useModalBar({ title: data.title });

  return (
    <>
      {isShowCsv && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <CSVHandler
            template={csvTemplate}
            hint={gUtils.authText.fontCfpCards.warningMsg}
            loading={csvLoading}
            setData={csvData}
          />
        </Box>
      )}
      {children}
      <Box>
        <Box sx={{ ...sheetCardSx, ...iosSwitchSx }}>
          <Box component="label" sx={{ display: 'flex', alignItems: 'center', minHeight: 52, pl: '16px', pr: '8px' }}>
            <Typography sx={{ flex: 1, fontSize: 17, color: ios.label }}>{data.h2}</Typography>
            <Switch checked={reading} disabled={disabled} onChange={() => goSet?.(!reading)} />
          </Box>
        </Box>
        {reading ? (
          <Box sx={{ pt: '12px' }}>
            <Cfpupload id={id} mdatas={mdatas} addCard={addCard} isBindMm={isBindMm} tagTitle={tagTitle} />
          </Box>
        ) : (
          <SheetNote>{data.b2t}</SheetNote>
        )}
      </Box>
    </>
  );
};

export default CfpheaderCards;
