import { useCallback, useContext, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import {
  assistantPages,
  assistantPage,
  currentDeviceId,
  matchesDeviceMentions,
  pagesNeedingDevice,
} from '@/routes/assistant';
import { appEvent } from '@/services/appNavigation';
import { navigationVersion, shopLink, shopDestinations } from '@/services/assistantHandoff';
import {
  assistantSettings,
  bleSetting,
  canAssist,
  settingChoices,
  settingLabel,
  settingValue,
} from '@/services/assistantSettings';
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
  const ui = {
    pages,
    needsDevice: pagesNeedingDevice(pages, start),
    settings,
    choices: settingChoices(settings),
    remote: { pages: shopDestinations, store: start.store },
  };
  const offer = settings.includes(previous?.target) && currentTurn(start, previous) ? previous : undefined;
  if (offer) ui.offer = { target: offer.target, hasValue: !!offer.value };

  async function apply(action, active = () => true) {
    const { target, value, confirmed } = action;
    const current = live.current;
    const { location, gStripe, t, navigate, assistantControl } = current;
    const cancelled = t('aiAssistant.action.cancelled');
    const moved = start.location.key !== location.key;
    if (
      !isCurrent() ||
      gStripe.isPending ||
      companyID !== gStripe.customerInfo.companyID ||
      // 首頁補上預設設備或公司首頁仍是同一次導覽。寫入和確認一律綁定原頁。
      (moved && (action.apply || confirmed || location.state?.defaultFor !== start.location.key))
    )
      return cancelled;
    if (shopDestinations.includes(target)) {
      if (action.store !== start.store) return cancelled;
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
      return cancelled;

    const before = assistantPage(action, start);
    // 客人沒有點選預設設備，依發問時的位置、最新清單和權限重新解析。
    const page = assistantPage(action, moved ? { ...current, location: start.location } : current);
    if (page.error) return page.error;
    const { device, pathname, search, state } = page;
    if (before.error || !samePage(before, page) || before.device?.deviceUUID !== device?.deviceUUID) return cancelled;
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
        return cancelled;
      assistantControl.current = null;
      await control.save(proposal.value.raw);
      return t(target === 'hubLed' ? 'aiAssistant.action.sent' : 'aiAssistant.action.saved', {
        setting: settingLabel(target, device, t),
        value: proposal.value.label,
      });
    }
    if (confirmed) return capable && matches && continuing && offer.value ? save(offer) : cancelled;

    const chosen = settingValue(target, value, t);
    if (direct && continuing) return chosen ? save({ ...offer, value: chosen }) : t('aiAssistant.action.invalid');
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
    if (page.select) return t('aiAssistant.action.select');
    if (value === null) return;
    if (!capable) {
      if (settings.includes(target)) return t('aiAssistant.action.unsupported');
      if (assistantSettings.includes(target)) return t('lockSettings.useApp');
      return;
    }
    if (value !== undefined && !chosen) return t('aiAssistant.action.invalid');
    if (ble?.error) return t(ble.error);
    if (direct) return save(followUp);
    return {
      text: t(
        chosen
          ? 'aiAssistant.action.confirmChange'
          : continuing
            ? 'aiAssistant.action.askValue'
            : 'aiAssistant.action.help',
        {
          setting: settingLabel(target, device, t),
          value: chosen?.label,
        }
      ),
      followUp,
    };
  }
  return { ui, apply, isCurrent };
}

export default function useAssistantActions(scope, store) {
  const context = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const navigate = useSettingsNavigate();
  const location = useLocation();
  const live = useRef();
  live.current = { ...context, location, navigate, t, store };
  return useCallback((offer, request, input) => prepareAssistantTurn(live, scope, offer, request, input), [scope]);
}
