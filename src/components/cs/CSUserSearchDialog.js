import { useEffect, useState } from 'react';
import { CircularProgress } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import { SheetField, useModalBar } from '@/components/Sheet';
import CsResults from '@/components/cs/CsResults';
import { useTranslation } from 'react-i18next';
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

const initialSearchState = { searching: false, rowDatas: null, totalCount: null };

const CSUserSearchDialog = ({ title, gManageEmployee, setSnackbarValue }) => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const [keyword, setKeyword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [searchState, setSearchState] = useState(initialSearchState);
  const [selectedEmail, setSelectedEmail] = useState('');
  const { searching, rowDatas, totalCount } = searchState;

  /* 关键字清空了：上一次的结果也一起清掉 */
  useEffect(() => {
    if (keyword.trim()) return;
    setSearchState(initialSearchState);
  }, [keyword]);

  const handleSearch = () => {
    const keywordStr = keyword.trim();
    if (!keywordStr || searching) return;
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

  /* 结果原文照登；每次查询都是新的清单，筛选框跟着清空 */
  const rows =
    rowDatas &&
    (Array.isArray(rowDatas) ? rowDatas : []).map((result, index) => ({
      key: `${result.type}-${index}`,
      text: getItemText(result.item),
    }));

  return (
    <>
      <CsResults
        key={searching && !rowDatas ? 'searching' : 'results'}
        rows={rows}
        total={totalCount ?? 0}
        keyword={keyword}
        onEmail={setSelectedEmail}
        search={
          <SheetField
            autoFocus
            label={t('cs.userSearch.placeholder')}
            placeholder={t('cs.userSearch.placeholder')}
            value={keyword}
            onChange={setKeyword}
            onEnter={handleSearch}
          />
        }
      />
      {searching && !rowDatas && <CircularProgress size={22} sx={{ alignSelf: 'center' }} />}
      <ActionMenu open={Boolean(selectedEmail)} onClose={() => setSelectedEmail('')}>
        <ActionMenuItem busy={confirming} onClick={handleCopyAndConfirm}>
          {t('cs.userSearch.autoLogin')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default CSUserSearchDialog;
