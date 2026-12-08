import React, { useEffect, useState } from 'react';
import { Box, CircularProgress, Link, Typography } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { SheetField, SheetNote, SheetText, sheetCardSx, useModalBar } from '@/components/Sheet';
import { ios } from '@/theme/appHomeStyle';
import { useTranslation } from 'react-i18next';
import { gUtils } from '@/utils/gUtils';
import { useOperationFailed } from '@/hooks/useFailureToast';

const getItemText = (item) => {
  if (typeof item === 'string') return item;
  if (item === undefined || item === null) return '';
  try {
    return JSON.stringify(item);
  } catch {
    return String(item);
  }
};

const getEmailMatches = (text) =>
  [...text.matchAll(/[^"'{}[\]\s,:;<>]+@[^"'{}[\]\s,:;<>]+/g)]
    .map((match) => {
      const email = match[0].replace(/[.!?]+$/, '');
      return { email, index: match.index };
    })
    .filter(({ email }) => gUtils.isValidEmail(email));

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
        sx={{ bgcolor: ios.tintFill, color: 'inherit', px: '2px', borderRadius: '2px' }}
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

const initialSearchState = { searching: false, rowDatas: null, totalCount: null };

const CSUserSearchDialog = ({ title, gManageEmployee, setSnackbarValue }) => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const [keyword, setKeyword] = useState('');
  const [resultKeyword, setResultKeyword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [searchState, setSearchState] = useState(initialSearchState);
  const [selectedEmail, setSelectedEmail] = useState('');
  const { searching, rowDatas, totalCount } = searchState;

  /* 关键字清空了：上一次的结果也一起清掉 */
  useEffect(() => {
    if (keyword.trim()) return;
    setResultKeyword('');
    setSearchState(initialSearchState);
  }, [keyword]);

  const handleSearch = () => {
    const keywordStr = keyword.trim();
    if (!keywordStr || searching) return;
    setResultKeyword('');
    setSearchState({ ...initialSearchState, searching: true });
    gManageEmployee.queryByCS(keywordStr, (res) => {
      if (res?.success === false) {
        setSearchState((prevState) => ({ ...prevState, searching: false }));
        operationFailed('components/cs/CSUserSearchDialog.handleSearch', res);
        return;
      }
      setSearchState({
        searching: !res.done,
        rowDatas: res.data,
        totalCount: res.totalCount ?? res.data?.length ?? 0,
      });
    });
  };
  useModalBar({
    title,
    confirmLabel: t('cs.search'),
    canConfirm: keyword.trim().length >= 3 && !searching,
    onConfirm: handleSearch,
  });

  const handleCopyAndConfirm = async () => {
    setConfirming(true);
    // Safari 弹窗与剪贴板都要求在用户手势的同步阶段触发：
    navigator.clipboard.writeText(selectedEmail).catch(() => {});
    const loginWindow = window.open('', '_blank');
    gManageEmployee.confirmQueryByCS(selectedEmail, async (res) => {
      setConfirming(false);
      if (res?.success === false) operationFailed('CSUserSearchDialog.confirmQueryByCS', res);
      else setSnackbarValue({ open: true, msg: res.message, severity: 'success' });
      let { loginUrl = null } = res?.success === false ? {} : res.data || {};
      if (loginUrl && loginWindow) {
        loginWindow.location.href = loginUrl;
      } else if (loginWindow) {
        loginWindow.close();
      }
    });
  };

  const resultItems = Array.isArray(rowDatas) ? rowDatas : [];
  const target = resultKeyword.trim().toLowerCase();
  const shownItems = target
    ? resultItems.filter((result) => getItemText(result.item).toLowerCase().includes(target))
    : resultItems;
  const highlightKeyword = resultKeyword.trim() || keyword;

  /* 一条结果：原文照登，关键字加底色，里面的邮箱可以点（点了选做什么） */
  const renderResultItem = (result) => {
    const text = getItemText(result.item);
    const content = [];
    let cursor = 0;
    getEmailMatches(text).forEach(({ email, index }) => {
      content.push(
        <React.Fragment key={`text-${cursor}`}>
          {renderHighlightedText(text.slice(cursor, index), highlightKeyword)}
        </React.Fragment>,
        <Link
          key={`email-${index}`}
          component="button"
          underline="none"
          sx={{ font: 'inherit', verticalAlign: 'baseline', textAlign: 'left' }}
          onClick={() => setSelectedEmail(email)}
        >
          {renderHighlightedText(email, highlightKeyword)}
        </Link>
      );
      cursor = index + email.length;
    });
    content.push(
      <React.Fragment key={`text-${cursor}`}>
        {renderHighlightedText(text.slice(cursor), highlightKeyword)}
      </React.Fragment>
    );
    return content;
  };

  return (
    <>
      <Box sx={sheetCardSx}>
        <SheetField
          autoFocus
          label={t('cs.userSearch.placeholder')}
          placeholder={t('cs.userSearch.placeholder')}
          value={keyword}
          onChange={setKeyword}
          onEnter={handleSearch}
        />
        {rowDatas && (
          <SheetField
            label={t('cs.userSearch.filterPlaceholder')}
            placeholder={t('cs.userSearch.filterPlaceholder')}
            value={resultKeyword}
            onChange={setResultKeyword}
          />
        )}
      </Box>
      {searching && !rowDatas && <CircularProgress size={22} sx={{ alignSelf: 'center' }} />}
      {rowDatas && (
        <Box>
          {shownItems.length > 0 ? (
            <Box sx={sheetCardSx}>
              {shownItems.map((result, index) => (
                <Typography
                  key={`${result.type}-${index}`}
                  sx={{ px: '16px', py: '10px', fontSize: 15, color: ios.label, overflowWrap: 'anywhere' }}
                >
                  {renderResultItem(result)}
                </Typography>
              ))}
            </Box>
          ) : (
            <SheetText>{t('cs.userSearch.noResults')}</SheetText>
          )}
          <SheetNote>{t('cs.userSearch.resultCount', { shown: resultItems.length, total: totalCount ?? 0 })}</SheetNote>
        </Box>
      )}
      <ActionMenu open={Boolean(selectedEmail)} onClose={() => setSelectedEmail('')}>
        <ActionMenuItem busy={confirming} onClick={handleCopyAndConfirm}>
          {t('cs.userSearch.autoLogin')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default CSUserSearchDialog;
