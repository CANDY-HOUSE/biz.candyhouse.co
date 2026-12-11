import { useCallback, useContext, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { failureMessage, notifyOperationFailure } from '@/services/operationFailure';

/* 页面用一个「失败了」的状态记操作结果时：状态一变成真就弹一次提示（不在页面上留横幅或红字）。
 * 状态记 error 本身（或 failureReason(error) 的结果）：有原因时提示后面用括号附上，本地判出来的失败有各自的句子。
 * msg 不传时用通用的「操作失败」；每次重试前要先把状态清回假，再失败才会再弹。 */
export function useFailureToast(failed, logScope, msg) {
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const text = failureMessage(t, failed, msg);
  useEffect(() => {
    if (failed) notifyOperationFailure(setSnackbarValue, logScope, text);
  }, [failed, logScope, setSnackbarValue, text]);
}

/* 在 catch 里直接报失败：operationFailed('哪里', error)。提示是通用的「操作失败」（系统不给权限时是「权限未被允许」），
 * 后面用括号附上 error 自己的原因；要换成更具体的句子就传第三个参数（已翻译）。 */
export function useOperationFailed() {
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  return useCallback(
    (logScope, error, msg) => notifyOperationFailure(setSnackbarValue, logScope, failureMessage(t, error, msg)),
    [setSnackbarValue, t]
  );
}
