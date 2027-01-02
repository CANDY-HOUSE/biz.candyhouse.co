import { useCallback, useEffect, useRef, useState } from 'react';
import { CircularProgress } from '@mui/material';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import LoadMore from '@/components/LoadMore';
import { FailureRetry } from '@/components/deferredComponent';
import { SheetField, useModalBar } from '@/components/Sheet';
import CsResults from '@/components/cs/CsResults';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { formatNumericDate } from '@/utils/dateTime';

// searching：正在問第一頁。found：{ keyword, rows, cursor }，keyword 是查出這些列的字；有 cursor 就是還有下一頁。
// failed：下一頁沒讀到時的那一筆失敗回覆（哨兵換成「重試」，原因寫在上面）
const initialSearchState = { searching: false, found: null, failed: null };

const CSUserSearchDialog = ({ title, gManageEmployee, setSnackbarValue }) => {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const { queryByCS } = gManageEmployee;
  const [keyword, setKeyword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [searchState, setSearchState] = useState(initialSearchState);
  const [selectedEmail, setSelectedEmail] = useState('');
  const { searching, found, failed } = searchState;
  // 正在等回覆的那一次請求：哨兵一直在畫面上時不重複問同一頁；回覆到了已經不是它（重新查詢、關鍵字清空了）就丟掉
  const asking = useRef(null);
  // 已經問過下一頁的那個 cursor：哨兵的函式在新的一頁畫上去之前還是舊的，同一個 cursor 不問第二次（問了同一頁會重複接上去）
  const asked = useRef(null);

  /* 关键字清空了：上一次的结果也一起清掉 */
  useEffect(() => {
    if (keyword.trim()) return;
    asking.current = null;
    setSearchState(initialSearchState);
  }, [keyword]);

  // 問一頁：不帶 cursor 是重新查詢（清掉上一次的結果），帶 cursor 是接在後面的下一頁
  const load = useCallback(
    (asked, cursor) => {
      const request = {};
      asking.current = request;
      if (!cursor) setSearchState({ ...initialSearchState, searching: true });
      queryByCS(asked, cursor, (res) => {
        if (asking.current !== request) return;
        asking.current = null;
        if (res?.success === false) {
          // 沒讀到：這個 cursor 可以再問（按「重試」）
          asked.current = null;
          setSearchState((state) => ({ ...state, searching: false, failed: cursor ? res : null }));
          operationFailed('components/cs/CSUserSearchDialog.load', res);
          return;
        }
        const { rows, cursor: next } = res.data;
        setSearchState((state) => ({
          ...initialSearchState,
          found: { keyword: asked, rows: cursor ? [...state.found.rows, ...rows] : rows, cursor: next },
        }));
      });
    },
    [queryByCS, operationFailed]
  );
  const handleSearch = () => {
    const asked = keyword.trim();
    if (asked && !searching) load(asked);
  };
  // 哨兵捲進畫面就讀下一頁，一直讀到沒有 cursor。每讀到一頁 found 就換一個，這個函式跟著換，哨兵還在畫面上就會接著讀
  const loadNext = useCallback(() => {
    if (asking.current || asked.current === found.cursor) return;
    asked.current = found.cursor;
    load(found.keyword, found.cursor);
  }, [load, found]);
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

  /* 一列：欄位的值用「 · 」隔開（和書類検索同一個寫法），空的不列；持有人的信箱可以點（自動登入）。
   * 帳號的列下面一行一個聯絡方式（雲端給的就是要列的、排好的順序：現在的在前，用過的在後），全部列出、不截斷：
   * 「種類：值（已驗證／未驗證）（開始〜結束）」，現在的沒有結束。開始是雲端記下這個值的時間 */
  const roles = [t('deviceMember.role.owner'), t('deviceMember.role.manager'), t('deviceMember.role.guest')];
  const kinds = { email: t('cs.userSearch.email'), phone: t('cs.userSearch.phone'), alias: t('cs.userSearch.alias') };
  // 認得的來源有自己的叫法；其餘（LINE、X…，雲端以後加的）照來源的名字寫
  const sources = {
    'phone account': kinds.phone,
    'alias account-name': t('cs.userSearch.name'),
    'alias app2021': t('cs.userSearch.oldAppName'),
  };
  const contactLine = ({ kind, source, value, verified, until, since }) =>
    [
      `${sources[`${kind} ${source}`] ?? [kinds[kind], source].filter(Boolean).join(' ')}：${value}`,
      verified !== undefined && `（${verified ? t('cs.userSearch.verified') : t('cs.userSearch.unverified')}）`,
      `（${formatNumericDate(since)}〜${until === undefined ? '' : formatNumericDate(until)}）`,
    ]
      .filter(Boolean)
      .join('');
  const rows =
    found &&
    found.rows.map(({ type, subUUID, name, email, contacts, deviceUUID, deviceName, deviceModel, keyLevel }) => ({
      key: type === 'user' ? `user-${subUUID}` : `device-${deviceUUID}-${subUUID}`,
      email,
      text: [
        (type === 'user'
          ? [name, email, subUUID]
          : [deviceName, deviceModel, deviceUUID, roles[keyLevel] ?? keyLevel, email, subUUID]
        )
          .filter((value) => value !== undefined && value !== '')
          .join(' · '),
        ...(contacts ?? []).map(contactLine),
      ].join('\n'),
    }));

  return (
    <>
      <CsResults
        rows={rows}
        keyword={keyword}
        paged={Boolean(found?.cursor)}
        more={
          found?.cursor &&
          (failed ? (
            // 按「重試」把哨兵放回來，哨兵在畫面上就會再讀這一頁
            <FailureRetry error={failed} onRetry={() => setSearchState((state) => ({ ...state, failed: null }))} />
          ) : (
            <LoadMore onMore={loadNext} />
          ))
        }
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
      {searching && <CircularProgress size={22} sx={{ alignSelf: 'center' }} />}
      <ActionMenu open={Boolean(selectedEmail)} onClose={() => setSelectedEmail('')}>
        <ActionMenuItem busy={confirming} onClick={handleCopyAndConfirm}>
          {t('cs.userSearch.autoLogin')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default CSUserSearchDialog;
