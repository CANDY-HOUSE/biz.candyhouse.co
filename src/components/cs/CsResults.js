import React, { useEffect, useState } from 'react';
import { Box, ButtonBase, Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { SheetField, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { ios } from '@/theme/appHomeStyle';

const renderHighlightedText = (text, keyword) => {
  const target = keyword.trim();
  if (!target) return text;

  const parts = [];
  const lowerText = text.toLowerCase();
  const lowerTarget = target.toLowerCase();
  let cursor = 0;
  let matchIndex = lowerText.indexOf(lowerTarget, cursor);

  while (matchIndex >= 0) {
    if (matchIndex > cursor) {
      parts.push(text.slice(cursor, matchIndex));
    }
    parts.push(
      <Box
        key={`${matchIndex}-${parts.length}`}
        component="mark"
        sx={{ bgcolor: ios.tintFill, color: 'inherit', borderRadius: '2px' }}
      >
        {text.slice(matchIndex, matchIndex + target.length)}
      </Box>
    );
    cursor = matchIndex + target.length;
    matchIndex = lowerText.indexOf(lowerTarget, cursor);
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return parts;
};

/* 客服工具的結果清單：一列一行文字，上方的「結果内を検索」留下含那些字的列，並把字標色。
 * rows：[{ key, text, email? }]，還沒有結果時是 null。keyword：查出這些列的字（沒在結果裡再篩時標這個）。
 * search：放在篩選框上面的欄位（查詢用的關鍵字框），沒有就只有篩選框。
 * onEmail：列的 email（列自己帶的欄位，不從文字裡猜）在文字裡的那一段可以點。onRow：整列可以點。empty：一列都沒有時的說明。
 * paged：結果是伺服器一頁一頁給的，還沒讀完，所以不在畫面上再篩（篩不到沒讀到的列）；more 是讀下一頁的零件（按鈕或哨兵），
 * 讀到的頁一列都沒有而還有下一頁時也照放。 */
export default function CsResults({ rows, keyword = '', search, onEmail, onRow, empty, paged = false, more }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  /* 結果清掉了（重新查詢、關鍵字清空）：篩選的字也一起清掉 */
  useEffect(() => {
    if (!rows) setFilter('');
  }, [rows]);
  const target = rows ? filter.trim().toLowerCase() : '';
  const shown = target ? rows.filter((row) => row.text.toLowerCase().includes(target)) : (rows ?? []);
  const highlight = target ? filter : keyword;

  /* 一列的內容：關鍵字加底色，列帶著 email 而且可以點時把那一段做成連結 */
  const content = ({ text, email }) => {
    const at = onEmail && email ? text.indexOf(email) : -1;
    if (at < 0) return renderHighlightedText(text, highlight);
    return [
      <React.Fragment key="before">{renderHighlightedText(text.slice(0, at), highlight)}</React.Fragment>,
      <Link
        key="email"
        component="button"
        underline="none"
        sx={{ font: 'inherit', verticalAlign: 'baseline', textAlign: 'left' }}
        onClick={() => onEmail(email)}
      >
        {renderHighlightedText(email, highlight)}
      </Link>,
      <React.Fragment key="after">{renderHighlightedText(text.slice(at + email.length), highlight)}</React.Fragment>,
    ];
  };
  // 一列的文字可以有好幾行（帳號的聯絡方式一行一個）：換行照文字裡的
  const rowSx = {
    px: '16px',
    py: '10px',
    fontSize: 15,
    color: ios.label,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-line',
  };

  return (
    <>
      {(search || (rows && !paged)) && (
        <Box sx={sheetCardSx}>
          {search}
          {rows && !paged && (
            <SheetField
              label={t('cs.userSearch.filterPlaceholder')}
              placeholder={t('cs.userSearch.filterPlaceholder')}
              value={filter}
              onChange={setFilter}
            />
          )}
        </Box>
      )}
      {rows && (
        <Box>
          {shown.length > 0 ? (
            <Box sx={sheetCardSx}>
              {shown.map((row) =>
                onRow ? (
                  <ButtonBase
                    key={row.key}
                    onClick={() => onRow(row)}
                    sx={{ display: 'block', width: '100%', textAlign: 'left', '&:active': { bgcolor: ios.pressed } }}
                  >
                    <Typography sx={rowSx}>{content(row)}</Typography>
                  </ButtonBase>
                ) : (
                  <Typography key={row.key} sx={rowSx}>
                    {content(row)}
                  </Typography>
                )
              )}
              {more}
            </Box>
          ) : (
            more || <SheetText>{rows.length > 0 || !empty ? t('cs.userSearch.noResults') : empty}</SheetText>
          )}
          {!paged && (
            <SheetNote>{t('cs.userSearch.resultCount', { shown: shown.length, total: rows.length })}</SheetNote>
          )}
        </Box>
      )}
    </>
  );
}
