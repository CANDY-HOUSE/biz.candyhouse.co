import React, { useEffect, useRef, useState } from 'react';
import { Box, IconButton, InputBase } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CancelRoundedIcon from '@mui/icons-material/CancelRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { useTranslation } from 'react-i18next';
import { circleButtonSx, ios } from '@/theme/appHomeStyle';

// The add button of every list: a round "+" at the right end of the list's first row, beside the search box.
export const AddButton = ({ onClick }) => {
  const { t } = useTranslation();
  return (
    <IconButton aria-label={t('bizui.common.add')} onClick={onClick} sx={{ ...circleButtonSx, ml: '8px' }}>
      <AddRoundedIcon />
    </IconButton>
  );
};

/**
 * The search box of every list: one look (iOS search field), always the first row of the list it filters.
 * It only reports the text; filtering a list the page already holds is useSearch (hooks/useSearch.js).
 *
 * callSearch(text)  called on every change — at once, or after `delay` ms without typing when the
 *                   search is a server request (the IR remote catalogue)
 * placeholder       says what is searched ("デバイスを検索"); defaults to the plain "検索"
 * initialValue      text to start with (a page restoring its search)
 * onAdd             the list can be added to: the add button follows the box
 */
export const DataSearch = ({ callSearch, initialValue = '', placeholder, delay = 0, onAdd }) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState(initialValue);
  useEffect(() => setSearch(initialValue), [initialValue]);

  const callSearchRef = useRef(callSearch);
  callSearchRef.current = callSearch;
  const timerRef = useRef(0);
  const inputRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const change = (value, wait) => {
    setSearch(value);
    clearTimeout(timerRef.current);
    if (wait) timerRef.current = setTimeout(() => callSearchRef.current?.(value), wait);
    else callSearchRef.current?.(value);
  };

  /* 清除：输入法还在组字时（日文、中文），光把文字清掉，候选条会留在画面上。
     先让输入框失焦结束组字，清空后再把焦点放回去，键盘不收起 */
  const clear = () => {
    inputRef.current?.blur();
    change('', 0);
    inputRef.current?.focus();
  };

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flex: 1,
          minWidth: 0,
          height: 38,
          borderRadius: '12px',
          bgcolor: ios.fill,
        }}
      >
        <SearchRoundedIcon sx={{ ml: '10px', mr: '6px', fontSize: 22, color: ios.secondaryLabel }} />
        <InputBase
          inputRef={inputRef}
          value={search}
          onChange={(event) => change(event.target.value, delay)}
          placeholder={placeholder ?? t('contacts.search')}
          inputProps={{ 'aria-label': placeholder ?? t('contacts.search'), enterKeyHint: 'search' }}
          sx={{
            flex: 1,
            minWidth: 0,
            fontSize: 17,
            color: ios.label,
            '& input': { p: 0 },
            '& input::placeholder': { color: ios.secondaryLabel, opacity: 1 },
          }}
        />
        {search && (
          <IconButton
            aria-label={t('contacts.clearSearch')}
            onClick={clear}
            size="small"
            sx={{ mr: '4px', color: ios.secondaryLabel }}
          >
            <CancelRoundedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        )}
      </Box>
      {onAdd && <AddButton onClick={onAdd} />}
    </Box>
  );
};
