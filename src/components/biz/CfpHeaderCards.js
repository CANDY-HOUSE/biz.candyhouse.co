import React, { forwardRef, useImperativeHandle, useState } from 'react';
import { Box, IconButton, Typography, Card, CardHeader, CardContent } from '@mui/material';
import Hider from '@/components/biz/Hider';
import AddIcon from '@mui/icons-material/AddRounded';
import CloseIcon from '@mui/icons-material/CloseRounded';
import { panelCardSx, panelHeadingSx, panelNoteSx, tableTitleSx } from './device/tableSkin';
import { toolButtonSx } from '@/theme/appHomeStyle';
import CSVHandler from './device/CSVHandler';
import { Cfpupload } from './device/CfpUpload';
import { gUtils } from '@/utils/gUtils';

const CfpheaderCards = forwardRef(
  (
    {
      data,
      mdatas,
      addCard,
      goSet,
      buttonTitle,

      isBindMm = true,
      csvData,
      csvDownData,
      isShowCsv = true,
      tagTitle,
      id = 'cardID',
      csvLoading,
    },
    ref
  ) => {
    const [readCardContent, setReadCardContent] = useState(false);
    // 暴露方法给父组件
    useImperativeHandle(ref, () => ({
      setReadCardContent: (content) => {
        setReadCardContent(content);
      },
    }));

    const readCardClick = () => {
      let nIschoose = !readCardContent;
      if (goSet) {
        goSet(nIschoose);
      }
    };

    return (
      <Card elevation={0} sx={panelCardSx}>
        <CardHeader
          title={
            <Box
              sx={{
                display: 'flex',
                mb: '1px',
                justifyContent: 'space-between',
              }}
            >
              <Typography sx={{ ...tableTitleSx, ml: '9px' }}>{data.title}</Typography>
              <Box sx={{ display: 'flex' }}>
                {isShowCsv && (
                  <CSVHandler
                    hint={gUtils.authText.fontCfpCards.warningMsg}
                    loading={csvLoading}
                    setData={csvData}
                    downData={csvDownData}
                  />
                )}
              </Box>
            </Box>
          }
        />
        <CardContent>
          <Box sx={{ mt: '1px' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Typography sx={{ ...panelHeadingSx, ml: '9px' }}>{data.h2}</Typography>

              <IconButton onClick={readCardClick} sx={toolButtonSx}>
                {!readCardContent ? <AddIcon /> : <CloseIcon />}
              </IconButton>
            </Box>
            <Hider show={!readCardContent} sx={{ marginTop: '20px' }}>
              {/* 按取得按鈕前的顯示 */}
              <Box>
                <Typography sx={{ ...panelNoteSx, ml: '9px', mt: '10px' }}>{data.b2t}</Typography>
              </Box>

              <Box
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <Cfpupload
                  id={id}
                  isMobile={!isShowCsv}
                  mdatas={mdatas}
                  addCard={addCard}
                  buttonTitle={buttonTitle}
                  isBindMm={isBindMm}
                  tagTitle={tagTitle}
                />
              </Box>
            </Hider>
          </Box>
        </CardContent>
      </Card>
    );
  }
);

export default CfpheaderCards;
