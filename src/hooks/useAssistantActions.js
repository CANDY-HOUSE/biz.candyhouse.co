import { useCallback, useContext, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import {
  assistantPages,
  assistantPage,
  currentDeviceId,
  deviceContext,
  deviceNeedsConfirmation,
} from '@/routes/assistant';
import { appEvent } from '@/services/appNavigation';
import { navigationVersion, shopLink, shopDestinations } from '@/services/assistantHandoff';
import { assistantSettings, bleSetting, canAssist, settingChoices, settingValue } from '@/services/assistantSettings';
import { matchesControlValue } from './useAssistantControl';

const SIGN_OUT = 'signOut';

function pageParams(page) {
  const params = new URLSearchParams(page.search);
  params.delete('appHome');
  return params.toString();
}
const samePage = (a, b) =>
  a.pathname === b.pathname && pageParams(a) === pageParams(b) && currentDeviceId(a) === currentDeviceId(b);

function controlProblem(context, offer) {
  const { location, gStripe, assistantControl } = context;
  if (
    !offer.request ||
    offer.version !== navigationVersion() ||
    location.state?.assistantRequest !== offer.request ||
    location.state.focusSetting !== offer.target ||
    gStripe.customerInfo.companyID !== offer.companyID
  )
    return 'cancelled';
  const page = assistantPage({ target: offer.target }, context);
  if (
    page.error ||
    !samePage(page, location) ||
    !canAssist(offer.target, page.device) ||
    page.device?.deviceUUID !== offer.id ||
    page.device?.deviceName !== offer.name
  )
    return 'cancelled';
  const ble = bleSetting(offer.target, page.device);
  if (ble?.error) return ble.error;
  const control = assistantControl?.current;
  if (!control) return 'changed';
  if (
    control.request !== offer.request ||
    control.target !== offer.target ||
    control.deviceUUID !== offer.id ||
    (control.key !== undefined && control.key !== location.key)
  )
    return 'cancelled';
  if (ble && !matchesControlValue(assistantControl, ble.value)) return 'changed';
  if (!control.save && (offer.value || control.key !== undefined)) return 'unavailable';
}

export function prepareAssistantTurn(live, scope, previous, request, input) {
  const version = navigationVersion();
  const isCurrent = () => version === navigationVersion() && scope.current();
  const start = live.current;
  const companyID = start.gStripe.customerInfo.companyID;
  const pages = [...assistantPages(start), SIGN_OUT];
  const settings = pages.filter((key) => canAssist(key));
  const ui = {
    pages,
    ...deviceContext(pages, start),
    settings,
    // 這個畫面只能查看的設定事先告訴模型，由模型自己向客人說明。
    appOnly: assistantSettings.filter((key) => pages.includes(key) && !settings.includes(key)),
    choices: settingChoices(settings),
    remote: { pages: shopDestinations, store: start.store },
  };
  // 只帶回能在目前頁面核對的結果。客人已離頁或頁面重新導向時，不能據此宣稱導覽失敗。
  let offer;
  const { location } = start;
  if (previous?.companyID === companyID && previous?.version === version) {
    const opened =
      previous.page && previous.request === location.state?.assistantRequest && samePage(location, previous.page);
    const atOrigin = previous.origin === location.key && previous.originDevice === currentDeviceId(location);
    if (opened || atOrigin) {
      if (pages.includes(previous.navigation?.target)) {
        ui.navigation = opened ? { ...previous.navigation, status: 'opened' } : previous.navigation;
      }
      if (pages.includes(previous.outcome?.target)) ui.outcome = previous.outcome;
    }
    if (settings.includes(previous.target)) {
      const problem = controlProblem(start, previous);
      if (!problem) {
        offer = previous;
        ui.offer = { target: offer.target, hasValue: !!offer.value };
      } else if (location.state?.assistantRequest === previous.request && (!previous.page || opened)) {
        ui.outcome = { target: previous.target, code: problem, device: previous.name, value: previous.value?.code };
      }
    }
  }
  const feedback = { companyID, version, origin: location.key, originDevice: currentDeviceId(location) };

  async function apply(action, active = () => true) {
    const { target, value, confirmed } = action;
    const current = live.current;
    const { location, gAuth, gStripe, navigate, assistantControl } = current;
    if (!confirmed && target !== SIGN_OUT && !shopDestinations.includes(target))
      feedback.navigation = { target, status: 'failed' };
    // 畫面只回報核對過的事實，句子由模型撰寫。
    const report = (code, device, value) => {
      const outcome = {
        code,
        ...(pages.includes(target) && { target }),
        ...(device && { device }),
        ...(value && { value }),
      };
      if (code !== 'confirm') feedback.outcome = outcome;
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
    if (target === SIGN_OUT) {
      // 從官網帶來的連結沒有 apply，不能替客人登出。
      if (action.apply !== true) return report('cancelled');
      const { success } = await gAuth.handleSignout();
      return success ? undefined : report('unconfirmed');
    }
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
    const chosen = settingValue(target, value, device);
    const direct =
      action.apply &&
      chosen?.code === value &&
      !(continuing && offer.value) &&
      (!device || !deviceNeedsConfirmation(action, device, current, input));

    // 有值的提議與寫入必須等同一控制項就緒。確認時不再用客人回覆的文字重選裝置。
    async function resolveSetting(proposal, write) {
      const control = assistantControl?.current;
      if (control && !control.save && control.key === undefined) {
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
      const problem =
        !active() || !isCurrent() || latest.gStripe.isPending || !assistantPages(latest).includes(target)
          ? 'cancelled'
          : controlProblem(latest, proposal);
      if (problem) {
        if (control?.request === proposal.request && assistantControl.current === control)
          assistantControl.current = null;
        return problem === 'cancelled' ? report(problem) : report(problem, name, proposal.value.code);
      }
      if (!write) return { ...report('confirm', name, proposal.value.code), followUp: proposal };
      assistantControl.current = null;
      // 寫入已開始但尚無回執。若控制項拋錯，保留原始錯誤和未確認狀態。
      report('unconfirmed', name, proposal.value.code);
      await control.save(proposal.value.raw);
      return report(target === 'hubLed' ? 'sent' : 'saved', name, proposal.value.code);
    }
    if (confirmed) return capable && continuing && offer.value ? resolveSetting(offer, true) : report('cancelled');

    const invalid = () => report('invalid', name, typeof value === 'string' && value);
    if (direct && continuing) {
      delete feedback.navigation;
      return chosen ? resolveSetting({ ...offer, value: chosen }, true) : invalid();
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
    return chosen ? resolveSetting(followUp, direct) : { followUp };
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
