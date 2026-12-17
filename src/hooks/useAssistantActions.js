import { useCallback, useContext, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import {
  assistantPages,
  assistantPage,
  currentDeviceId,
  deviceFits,
  matchesDeviceMentions,
  pagesNeedingDevice,
} from '@/routes/assistant';
import { appEvent } from '@/services/appNavigation';
import { navigationVersion, shopLink, shopDestinations } from '@/services/assistantHandoff';
import { assistantSettings, bleSetting, canAssist, settingChoices, settingValue } from '@/services/assistantSettings';
import { matchesControlValue } from './useAssistantControl';

function pageParams(page) {
  const params = new URLSearchParams(page.search);
  params.delete('appHome');
  return params.toString();
}
const samePage = (a, b) =>
  a.pathname === b.pathname && pageParams(a) === pageParams(b) && currentDeviceId(a) === currentDeviceId(b);
const currentTurn = (context, offer) => {
  const { location, gStripe, assistantControl } = context;
  const control = assistantControl?.current;
  if (
    !offer ||
    !offer.request ||
    control?.request !== offer.request ||
    (control.key !== undefined && !control.save) ||
    control.target !== offer.target ||
    control.deviceUUID !== offer.id ||
    offer.version !== navigationVersion() ||
    location.state?.assistantRequest !== offer.request ||
    location.state.focusSetting !== offer.target ||
    gStripe.customerInfo.companyID !== offer.companyID
  )
    return false;
  const page = assistantPage({ target: offer.target }, context);
  if (
    !samePage(page, location) ||
    !canAssist(offer.target, page.device) ||
    page.device?.deviceUUID !== offer.id ||
    page.device?.deviceName !== offer.name
  )
    return false;
  const ble = bleSetting(offer.target, page.device);
  return !ble || (!ble.error && matchesControlValue(assistantControl, ble.value));
};

export function prepareAssistantTurn(live, scope, previous, request, input) {
  const version = navigationVersion();
  const isCurrent = () => version === navigationVersion() && scope.current();
  const start = live.current;
  const companyID = start.gStripe.customerInfo.companyID;
  const pages = assistantPages(start);
  const settings = pages.filter((key) => canAssist(key));
  const currentId = currentDeviceId(start.location);
  const named = start.gManageDevice.companyDevices.filter((d) => d.deviceName);
  const ui = {
    pages,
    needsDevice: pagesNeedingDevice(pages, start),
    // 把真實的裝置名稱交給模型辨認，客人不必逐字輸入。導覽時仍以當下的清單和權限重新解析。
    ...(start.gManageDevice.devicesLoaded && {
      devices: named.map((d) => d.deviceName),
      fits: deviceFits(pages, named, start),
      currentDevice:
        currentId && start.gManageDevice.companyDevices.find((d) => d.deviceUUID === currentId)?.deviceName,
    }),
    settings,
    // 這個畫面只能查看的設定事先告訴模型，由模型自己向客人說明。
    appOnly: assistantSettings.filter((key) => pages.includes(key) && !settings.includes(key)),
    choices: settingChoices(settings),
    remote: { pages: shopDestinations, store: start.store },
  };
  const offer = settings.includes(previous?.target) && currentTurn(start, previous) ? previous : undefined;
  if (offer) ui.offer = { target: offer.target, hasValue: !!offer.value };

  // 開頁和寫入是兩個獨立的事實。只帶回同一空間的上一輪結果，不重送設定值或操作。
  if (previous?.companyID === companyID && previous?.version === version) {
    if (pages.includes(previous.navigation?.target)) {
      const opened =
        previous.page &&
        previous.request === start.location.state?.assistantRequest &&
        samePage(start.location, previous.page);
      ui.navigation = { target: previous.navigation.target, status: opened ? 'opened' : 'failed' };
    }
    if (pages.includes(previous.outcome?.target)) ui.outcome = previous.outcome;
  }
  const feedback = { companyID, version };

  async function apply(action, active = () => true) {
    const { target, value, confirmed } = action;
    const current = live.current;
    const { location, gStripe, navigate, assistantControl } = current;
    if (!confirmed && !shopDestinations.includes(target)) feedback.navigation = { target, status: 'failed' };
    // 畫面只回報核對過的事實，句子由模型撰寫。
    const report = (code, device, value) => {
      const outcome = {
        code,
        ...(pages.includes(target) && { target }),
        ...(device && { device }),
        ...(value && { value }),
      };
      if (code !== 'confirm') feedback.outcome = { target, code };
      return { outcome };
    };
    const moved = start.location.key !== location.key;
    if (
      !isCurrent() ||
      gStripe.isPending ||
      companyID !== gStripe.customerInfo.companyID ||
      // 首頁補上預設設備或公司首頁仍是同一次導覽。寫入和確認一律綁定原頁。
      (moved && (action.apply || confirmed || location.state?.defaultFor !== start.location.key))
    )
      return report('cancelled');
    if (shopDestinations.includes(target)) {
      if (action.store !== start.store) return report('cancelled');
      const url = shopLink(action);
      if (!appEvent('app-navigate', url)) window.location.assign(url);
      return;
    }
    if (
      !pages.includes(target) ||
      !assistantPages(current).includes(target) ||
      (action.apply !== undefined && (action.apply !== true || typeof value !== 'string')) ||
      (confirmed !== undefined &&
        (confirmed !== true || Object.keys(action).some((key) => !['target', 'confirmed'].includes(key))))
    )
      return report('cancelled');

    const before = assistantPage(action, start);
    // 客人沒有點選預設設備，依發問時的位置、最新清單和權限重新解析。
    const page = assistantPage(action, { ...current, location: moved ? start.location : location });
    if (page.error) return report(page.error, action.deviceName);
    const { device, pathname, search, state } = page;
    if (before.error || !samePage(before, page) || before.device?.deviceUUID !== device?.deviceUUID)
      return report('cancelled');
    const id = device?.deviceUUID;
    const name = device?.deviceName;
    const capable = settings.includes(target) && canAssist(target, device);
    // 只承接發問時仍有效的提議。除非明確點名另一台，補答必須由原控制項儲存。
    const continuing = offer?.target === target && (!action.deviceName || offer.id === id);
    // 改口時依實際裝置判定是否替換同一筆提議，重新說出裝置名稱也要確認新值。
    const matches = !device || matchesDeviceMentions(input, device, current.gManageDevice.companyDevices);
    const direct = action.apply && matches && !(continuing && offer.value);
    // 明確指令與確認都只能使用畫面上這次掛接的控制項，每次提議最多寫入一次。
    async function save(proposal) {
      const control = assistantControl?.current;
      // 等待畫面完成讀取並掛接可用的儲存操作；逾時後不補寫。
      if (direct && control && !control.save && control.key === undefined) {
        await new Promise((resolve) => {
          const timeout = setTimeout(resolve, 5000);
          control.ready = () => {
            clearTimeout(timeout);
            resolve();
          };
        });
        delete control.ready;
      }
      const latest = live.current;
      if (
        !active() ||
        !isCurrent() ||
        latest.gStripe.isPending ||
        !control?.save ||
        !currentTurn(latest, proposal) ||
        control.key !== latest.location.key ||
        !assistantPages(latest).includes(target)
      )
        return report('cancelled');
      assistantControl.current = null;
      // 寫入已開始但尚無回執。若控制項拋錯，保留原始錯誤和未確認狀態。
      feedback.outcome = { target, code: 'unconfirmed' };
      await control.save(proposal.value.raw);
      return report(target === 'hubLed' ? 'sent' : 'saved', name, proposal.value.code);
    }
    if (confirmed) return capable && matches && continuing && offer.value ? save(offer) : report('cancelled');

    const chosen = settingValue(target, value);
    const invalid = () => report('invalid', name, typeof value === 'string' && value);
    if (direct && continuing) {
      delete feedback.navigation;
      return chosen ? save({ ...offer, value: chosen }) : invalid();
    }
    const followUp = { request, version, target, companyID, id, name, value: chosen };
    const ble = capable && value !== null && bleSetting(target, device);
    const control =
      capable && !page.select && value !== null && !ble?.error && (value === undefined || chosen)
        ? { request, target, deviceUUID: id }
        : null;
    if (control && ble) control.value = ble.value;
    if (assistantControl) assistantControl.current = control;
    navigate(
      { pathname, search },
      { replace: samePage(location, page), state: { ...state, focusSetting: target, assistantRequest: request } }
    );
    // 下一輪才能從路由核對實際抵達的頁面與裝置。送出導覽指令只代表已請求。
    feedback.navigation.status = 'requested';
    feedback.request = request;
    feedback.page = { pathname, search, state };
    if (page.select) return report('select');
    if (value === null) return;
    if (!capable) {
      if (settings.includes(target)) return report('manual', name);
      return;
    }
    if (value !== undefined && !chosen) return invalid();
    if (ble?.error) return report(ble.error, name);
    if (direct) return save(followUp);
    // 缺值時由模型追問。只有畫面能核對實際待寫入的值並要求確認。
    if (!chosen) return { followUp };
    return { ...report('confirm', name, chosen.code), followUp };
  }
  return { ui, apply, isCurrent, feedback };
}

export default function useAssistantActions(scope, store) {
  const context = useContext(GlobalStateContext);
  const navigate = useSettingsNavigate();
  const location = useLocation();
  const live = useRef();
  live.current = { ...context, location, navigate, store };
  return useCallback((offer, request, input) => prepareAssistantTurn(live, scope, offer, request, input), [scope]);
}
