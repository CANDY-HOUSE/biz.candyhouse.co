import { useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useSettingsLocationState } from '@/components/settingsSubPage';

// 提議只由本次對話建立。頁面只掛接儲存操作，返回歷史頁時不能重新建立已失效的提議。
export function matchesControlValue(ref, value) {
  const control = ref.current;
  if (!control) return false;
  if (!Object.hasOwn(control, 'value')) control.value = value;
  if (Object.is(control.value, value)) return true;
  ref.current = null;
  return false;
}

export default function useAssistantControl(target, deviceUUID, value, save, editing = false) {
  const { assistantControl } = useContext(GlobalStateContext);
  const { key } = useLocation();
  const { focusSetting, assistantRequest } = useSettingsLocationState();
  const request = target && focusSetting === target && assistantRequest;
  const ref = useRef(null);
  useLayoutEffect(() => {
    const control = assistantControl?.current;
    if (!request || control?.request !== request || control.target !== target || control.deviceUUID !== deviceUUID)
      return;
    // 只等待首次載入。使用者正在編輯時取消本輪操作，避免手動儲存後又套用先前的指令。
    if (!save && !editing && control.key === undefined) return;
    if (editing || !save || !matchesControlValue(assistantControl, value)) {
      assistantControl.current = null;
      control.ready?.();
      return;
    }
    control.key = key;
    control.save = save;
    control.ready?.();
    return () => {
      delete control.save;
    };
  }, [assistantControl, key, request, target, deviceUUID, value, save, editing]);
  useEffect(() => {
    if (!request || !ref.current) return;
    const el = ref.current;
    // 路由先重設捲動位置，再把欄位移到氣泡上方的可見區域。
    const frame = window.requestAnimationFrame(() => {
      el.scrollIntoView?.({ block: window.innerWidth < 600 ? 'start' : 'center' });
      el.animate?.([{ backgroundColor: 'rgba(35, 178, 180, 0.22)' }, { backgroundColor: 'transparent' }], 1800);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [request]);
  return ref;
}
