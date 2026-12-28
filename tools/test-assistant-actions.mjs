import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryRouter } from 'react-router-dom';
import { loadAssistant } from './load-assistant.mjs';

const { PATHS: P, pageNames, ROUTES, MENU } = loadAssistant('src/routes/manifest.js');
const lock = { deviceName: '玄關', deviceUUID: 'D1', deviceModel: 'sesame_5', keyLevel: 0 };
// 畫面只回報代碼與核對過的名稱和值，句子由模型撰寫。
const fact = (code, target, device, value) => ({
  outcome: { code, ...(target && { target }), ...(device && { device }), ...(value && { value }) },
});
const general = ['language', 'appearance', 'profileName', 'companyName'];
const owner = (target) => (general.includes(target) ? undefined : lock.deviceName);
function setup({ app = true, personal = false, devices = [lock], autoMount = true } = {}) {
  const writes = [];
  const native = {
    bleConnected: true,
    settings: { autoLockSeconds: 5, sensorLockSeconds: 0, sensorInterval: 100, bleTxPower: 4 },
    peripheral: { radar: 23, triggerDelay: 0 },
  };
  const links = loadAssistant('@/services/assistantHandoff');
  const mocks = {
    '@/services/assistantHandoff': links,
    '@/i18n': { languages: [{ code: 'ja', label: '日本語' }] },
    '@/context/GlobalContextProvider': {},
    '@/services/deviceService': { isAppHome: app, deviceService: { getSnapshot: () => ({ D1: native, D2: native }) } },
    '@/services/appBridge': { isAppShell: app },
    '@/services/appSession': { appHostSupports: () => true },
  };
  const { prepareAssistantTurn } = loadAssistant('src/hooks/useAssistantActions.js', mocks);
  const customerInfo = {
    access: Object.values(pageNames),
    isSesameApp: personal,
    companyID: 'SPACE',
    subUUID: 'USER',
    isCS: true,
    employeeEmail: 'team@candyhouse.co',
  };
  const state = {
    gStripe: { customerInfo, priorityCompany: { companyID: 'SPACE' }, isOwner: true, canRename: true },
    gManageDevice: { devicesLoaded: true, companyDevices: devices, filteredSsmDevices: devices },
    gManageEmployee: {
      employees: { Items: [{ employeeName: 'A&B', employeeEmail: 'a@example.org', subUUID: 'usr' }] },
      employeeGroups: [{ name: 'A&B', gid: 'G' }],
    },
    gManageGroup: { deviceGroups: { Items: [{ name: 'A&B', gid: 'D' }] } },
    gManageAuthData: { nfcCards: [{ name: 'A&B', cardID: 'C' }] },
    location: { pathname: '/', key: 'start' },
    assistantControl: { current: null },
    navigate: ({ pathname, search }, { state: routeState, replace }) => {
      // 模擬路由完成後欄位掛載。需要驗證延遲、逾時和離線時可關閉自動掛載。
      if (autoMount)
        queueMicrotask(() => {
          const control = state.assistantControl.current;
          if (control?.request === routeState.assistantRequest && control.ready && control.key === undefined) mount();
        });
      state.replace = replace;
      state.location = {
        pathname,
        search: search ? '?' + search : '',
        state: routeState,
        key: routeState.assistantRequest,
      };
    },
  };
  const scope = { current: () => true };
  let sequence = 0;
  // 每次畫面更新都會有新的上下文；已送出的提問保留當時的路由。
  const live = {
    get current() {
      return { ...state };
    },
  };
  const turn = (previous, input) => prepareAssistantTurn(live, scope, previous, 'R' + ++sequence, input);
  function mount(offer) {
    const control = state.assistantControl.current;
    assert.equal(control.request, offer?.request ?? state.location.state.assistantRequest);
    control.key = state.location.key;
    control.save = (v) => writes.push(v);
    control.ready?.();
    return control;
  }
  return { state, scope, native, turn, writes, mount, links };
}

test('每個路由都有直接入口或需要先選對象的起點，選單項目沒有漏接', () => {
  const models = Object.values(loadAssistant('src/constants/sesameDeviceModel.js').sesameDeviceModel);
  const paths = new Set();
  const targets = new Set();
  for (const app of [true, false])
    for (const personal of [true, false]) {
      const devices = models.map((deviceModel, i) => ({
        ...lock,
        deviceModel,
        deviceUUID: 'U' + i,
        deviceName: 'N' + i,
      }));
      const { state, turn } = setup({ app, personal, devices });
      const { assistantPage } = loadAssistant('src/routes/assistant.js', {
        '@/services/deviceService': { isAppHome: app },
        '@/services/appBridge': { isAppShell: app },
        '@/services/appSession': { appHostSupports: () => true },
      });
      const { ui } = turn();
      assert.ok(ui.pages.length <= 96);
      assert.equal(new Set(ui.pages).size, ui.pages.length);
      for (const target of ui.pages.filter((page) => page !== 'signOut')) {
        for (const device of devices) {
          const page = assistantPage({ target, deviceName: device.deviceName, itemName: 'A&B' }, state);
          if (page.error) continue;
          assert.ok(
            ROUTES.some((r) => r.path === page.pathname),
            target
          );
          paths.add(page.pathname);
          targets.add(target);
        }
        assert.ok(targets.has(target), target);
      }
    }
  for (const entry of MENU.flatMap((m) => m.items || [m])) assert.ok(paths.has(entry.router), entry.router);
  // 只從已選的密碼、紀錄、遙控器、腳本、配對裝置或授權流程內繼續。
  const steps = new Map([
    [P.accessControl.passwordDetails, 'devicePasswords'],
    [P.history.envSnapshot, 'environmentSnapshot'],
    [P.ir.remotes, 'irAdd'],
    [P.ir.air, 'irRemotes'],
    [P.ir.nonAir, 'irRemotes'],
    [P.ir.match, 'irAdd'],
    [P.ir.learn, 'irAdd'],
    [P.deviceSetting.botScript, 'botScript'],
    [P.deviceSetting.autoUnlock, 'autoUnlock'],
    [P.deviceSetting.share, 'deviceShare'],
    [P.hub.ssmUpgrade, 'hubUpgrade'],
  ]);
  for (const key of steps.values()) assert.ok(targets.has(key), key);
  assert.deepEqual(new Set(ROUTES.map((r) => r.path).filter((path) => !paths.has(path))), new Set(steps.keys()));
});

test('以本空間資料解析名稱，重名回到清單，不能自行傳入網址、成員或裝置識別碼', async () => {
  const { state, turn } = setup();
  await turn().apply({ target: 'memberDetail', itemName: 'A&B', uid: 'other', url: 'https://example.org' });
  assert.equal(state.location.pathname, P.members.item);
  assert.equal(state.location.search, '?uid=usr');
  state.gManageEmployee.employees.Items.push({ employeeName: 'A&B', subUUID: 'other' });
  assert.deepEqual(await turn().apply({ target: 'memberDetail', itemName: 'A&B' }), fact('select', 'memberDetail'));
  assert.equal(state.location.pathname, P.members.list);
  for (const target of ['https://example.org', '__proto__', 'constructor', '/login']) {
    // 不在清單內的代號不是核對過的事實，不回報給模型。
    assert.deepEqual(await turn().apply({ target }), fact('cancelled'));
    assert.equal(state.location.pathname, P.members.list);
  }
  // 清單頁本身不需要另一句說明，後端已事先告知模型。
  assert.equal(await turn().apply({ target: 'environmentSnapshot' }), undefined);
  const own = setup({ personal: true });
  assert.ok(!own.turn().ui.pages.includes('members'));
  await own.turn().apply({ target: 'contactDetail', itemName: 'a@example.org' });
  assert.equal(new URLSearchParams(own.state.location.search).get('email'), 'a@example.org');
});

test('導覽只回報需要選裝置的頁面，單一相容機型或目前的門鎖可直接開啟角度設定', async () => {
  const other = { ...lock, deviceModel: 'hub_3', deviceUUID: 'D2', deviceName: '客廳' };
  const { state, turn, writes } = setup({ devices: [lock, other] });
  const angle = { target: 'lockAngle' };
  const initial = turn();
  assert.ok(initial.ui.pages.includes(angle.target));
  assert.ok(!initial.ui.settings.includes(angle.target));
  assert.ok(!initial.ui.needsDevice.includes(angle.target));
  await initial.apply(angle);
  assert.equal(state.location.pathname, P.deviceSetting.angle);
  assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID);
  state.gManageDevice.companyDevices.push({ ...lock, deviceUUID: 'D3', deviceName: '後門' });
  assert.ok(turn().ui.needsDevice.includes(angle.target));
  assert.equal(turn().ui.currentDevice, lock.deviceName);
  state.location = { pathname: '/', key: 'list' };
  const list = turn();
  assert.ok(list.ui.needsDevice.includes(angle.target));
  assert.ok(!list.ui.needsDevice.includes('hubSettings'));
  assert.ok(list.ui.needsDevice.every((page) => list.ui.pages.includes(page)));
  // 真實的裝置名稱交給模型辨認，其餘欄位不帶名稱。
  assert.deepEqual(
    list.ui.devices,
    state.gManageDevice.companyDevices.map((d) => d.deviceName)
  );
  assert.doesNotMatch(JSON.stringify({ ...list.ui, devices: undefined }), /玄關|後門|客廳/);
  // 每種裝置頁面適用哪些裝置以索引回報：角度設定只列門鎖，不含集線器。
  const names = list.ui.fits[angle.target].map((i) => list.ui.devices[i]);
  assert.ok(names.includes(lock.deviceName) && names.includes('後門'));
  assert.ok(list.ui.fits.hubSettings.every((i) => !names.includes(list.ui.devices[i])));
  assert.deepEqual(await list.apply(angle), fact('choose', angle.target));
  assert.equal(state.location.key, 'list');
  await turn().apply({ ...angle, deviceName: '後門' });
  assert.equal(state.location.pathname, P.deviceSetting.angle);
  assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), 'D3');
  assert.equal(state.assistantControl.current, null);
  assert.deepEqual(writes, []);
});

test('清單編號對應的原名優先於目前設備，即使正規化後相同', async () => {
  for (const [first, second] of [
    ['玄関1', '玄関１'],
    ['Door', 'door'],
    ['玄關', '玄關 '],
  ]) {
    const { state, turn, writes } = setup({
      devices: [
        { ...lock, deviceName: first },
        { ...lock, deviceName: second, deviceUUID: 'D2' },
      ],
    });
    state.location.search = '?deviceUUID=D1';
    const target = 'autoLock';
    const { followUp } = await turn(undefined, '2').apply({ target, deviceName: second, value: '10' });
    assert.equal(followUp.id, 'D2');
    assert.equal(followUp.name, second);
    assert.deepEqual(writes, []);
    assert.deepEqual(await turn(followUp).apply({ target, confirmed: true }), fact('saved', target, second, '10'));
    assert.deepEqual(writes, [10]);
  }
});

test('明確點名不相容時不換台，名稱有歧義時也不能以目前設備代選', async () => {
  const target = 'autoLock';
  const devices = [
    { ...lock, deviceName: 'Door' },
    { ...lock, deviceName: 'door', deviceUUID: 'D2' },
  ];
  const { state, turn, writes } = setup({ devices });
  state.location.search = '?deviceUUID=D1';
  assert.deepEqual(
    await turn().apply({ target, deviceName: 'DOOR', value: '30', apply: true }),
    fact('choose', target, 'DOOR')
  );
  assert.equal(state.location.key, 'start');
  devices[1].deviceModel = 'hub_3';
  assert.deepEqual(await turn().apply({ target, deviceName: 'door' }), fact('unsupported', target, 'door'));
  assert.equal(state.location.key, 'start');
  assert.deepEqual(writes, []);
});

test('完全重名時只有站內手動選擇的設備可承接需求，仍需確認才寫入', async () => {
  const { state, turn, writes } = setup({ personal: true, devices: [lock, { ...lock, deviceUUID: 'D2' }] });
  const action = { target: 'autoLock', deviceName: lock.deviceName, value: '30' };
  state.location = { pathname: '/', key: 'auto', search: '?deviceUUID=D1', state: { defaultFor: 'root' } };
  assert.equal(turn().ui.currentDevice, undefined);
  assert.deepEqual(await turn().apply(action), fact('choose', action.target, action.deviceName));
  state.location = { pathname: '/', key: 'manual', search: '?deviceUUID=D2' };
  assert.equal(turn().ui.currentDevice, lock.deviceName);
  assert.deepEqual(await turn().apply({ ...action, handoff: true }), fact('choose', action.target, action.deviceName));
  const proposed = await turn().apply({ ...action, apply: true });
  assert.equal(proposed.followUp.id, 'D2');
  assert.equal(proposed.outcome.code, 'confirm');
  assert.deepEqual(writes, []);
  assert.deepEqual(
    await turn(proposed.followUp).apply({ target: action.target, confirmed: true }),
    fact('saved', action.target, lock.deviceName, action.value)
  );
  assert.deepEqual(writes, [30]);
});

test('未點名時可導覽到唯一適用設備，離開目前設備不能直接寫入', async () => {
  const hub = { ...lock, deviceModel: 'hub_3', deviceUUID: 'H', deviceName: 'Hub' };
  const { state, turn, writes } = setup({ devices: [hub, lock] });
  state.location.search = '?deviceUUID=H';
  const result = await turn().apply({ target: 'autoLock', value: '30', apply: true });
  assert.deepEqual(result.outcome, fact('confirm', 'autoLock', lock.deviceName, '30').outcome);
  assert.equal(result.followUp.id, lock.deviceUUID);
  assert.deepEqual(writes, []);
});

test('跨站未點名不沿用 App 上次查看或網頁預選的設備，唯一相容時才導覽', async () => {
  for (const app of [true, false]) {
    const devices = [lock, { ...lock, deviceUUID: 'D2', deviceName: '後門' }];
    const { state, turn, writes } = setup({ app, personal: true, devices });
    state.location.search = '?deviceUUID=D1';
    if (!app) state.location.state = { defaultFor: 'root' };
    const handoff = { target: 'autoLock', handoff: true, value: '30' };
    assert.deepEqual(await turn().apply(handoff), fact('choose', handoff.target));
    assert.equal(state.location.key, 'start');
    assert.equal(state.assistantControl.current, null);
    devices[0] = { ...lock, deviceModel: 'hub_3' };
    const result = await turn().apply(handoff);
    assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), 'D2');
    if (app) assert.equal(result.outcome.code, 'confirm');
    assert.deepEqual(writes, []);
  }
});

test('同名裝置只在能開啟指定頁面的機型中導覽，不能據此代設', async () => {
  const hub = { ...lock, deviceModel: 'hub_3', deviceUUID: 'H' };
  const angle = { target: 'lockAngle', deviceName: lock.deviceName };
  for (const app of [true, false]) {
    const { state, turn, writes } = setup({ app, devices: [hub, lock] });
    const start = { pathname: '/', key: 'hub', search: '?deviceUUID=H' };
    state.location = start;
    await turn().apply(angle);
    assert.equal(state.location.pathname, P.deviceSetting.angle);
    assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID);
    state.location = start;
    const result = await turn(undefined, '玄關自動上鎖 30 秒').apply({
      target: 'autoLock',
      deviceName: lock.deviceName,
      value: '30',
      apply: true,
    });
    assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID);
    if (app) assert.deepEqual(result.outcome, fact('confirm', 'autoLock', lock.deviceName, '30').outcome);
    else assert.equal(result, undefined);
    state.location = start;
    state.gManageDevice.companyDevices.push({ ...lock, deviceUUID: 'D2' });
    await turn().apply(angle);
    assert.equal(state.location, start);
    assert.deepEqual(writes, []);
  }
});

test('開頁結果只能在相同空間延續，不能取代寫入授權', async () => {
  const { state, turn, writes } = setup();
  const page = turn();
  await page.apply({ target: 'autoLock', deviceName: lock.deviceName, value: null });
  assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID);
  assert.deepEqual(turn(page.feedback).ui.navigation, { target: 'autoLock', status: 'opened' });
  assert.equal(turn(page.feedback).ui.offer, undefined);
  state.location.search = '?deviceUUID=D2';
  assert.equal(turn(page.feedback).ui.navigation, undefined);
  state.gStripe.customerInfo.companyID = 'OTHER';
  assert.equal(turn(page.feedback).ui.navigation, undefined);
  assert.deepEqual(writes, []);
});

test('導覽後返回起點時，保留已請求的事實，不捏造失敗或保留提議', async (t) => {
  const router = createMemoryRouter([{ path: '*', element: null }]);
  t.after(() => router.dispose());
  const { state, turn } = setup({ personal: true });
  state.navigate = router.navigate;
  state.location = router.state.location;
  router.subscribe(({ location }) => (state.location = location));
  const page = turn();
  await page.apply({ target: 'autoLock', value: null });
  assert.equal(turn(page.feedback).ui.navigation.status, 'opened');
  await router.navigate(-1);
  const { ui } = turn(page.feedback);
  assert.equal(ui.navigation.status, 'requested');
  assert.equal(ui.offer, undefined);
});

test('已在設定頁時切換裝置，以實際抵達的裝置回報結果', async () => {
  const other = { ...lock, deviceUUID: 'D2', deviceName: '後門' };
  const { turn, state, writes } = setup({ devices: [lock, other] });
  const target = 'deviceSetting';
  await turn().apply({ target, deviceName: lock.deviceName });
  assert.ok(turn().ui.needsDevice.includes(target));
  assert.deepEqual(await turn().apply({ target, itemName: other.deviceName }), fact('choose', target));
  const next = turn();
  await next.apply({ target, deviceName: other.deviceName });
  assert.equal(turn(next.feedback).ui.currentDevice, other.deviceName);
  assert.equal(turn(next.feedback).ui.navigation.status, 'opened');
  state.navigate = () => {};
  const ignored = turn();
  await ignored.apply({ target, deviceName: lock.deviceName });
  assert.equal(turn(ignored.feedback).ui.navigation.status, 'requested');
  assert.deepEqual(writes, []);
});

test('開頁失敗與待寫入確認只回報事實，失敗不能變成設定提議', async () => {
  const { turn } = setup();
  const missing = turn();
  assert.deepEqual(
    await missing.apply({ target: 'autoLock', deviceName: '另一台' }),
    fact('choose', 'autoLock', '另一台')
  );
  const retry = turn(missing.feedback);
  assert.deepEqual(retry.ui.navigation, { target: 'autoLock', status: 'failed' });
  assert.equal(retry.ui.offer, undefined);
  assert.deepEqual(retry.ui.outcome, { target: 'autoLock', code: 'choose', device: '另一台' });
  assert.equal(turn({ ...missing.feedback, companyID: 'OTHER' }).ui.outcome, undefined);
  assert.equal(turn({ ...missing.feedback, version: -1 }).ui.outcome, undefined);
  const proposal = await turn().apply({ target: 'autoLock', value: '30' });
  assert.deepEqual(Object.keys(proposal), ['outcome', 'followUp']);
  assert.deepEqual(proposal.outcome, fact('confirm', 'autoLock', lock.deviceName, '30').outcome);
  assert.deepEqual(proposal.followUp.value, { raw: 30, code: '30' });
});

test('畫面可開啟但這個機型不能代設時，回報需在頁面上手動更改', async () => {
  const { state, turn, writes } = setup({ devices: [{ ...lock, deviceModel: 'sesame_4' }] });
  assert.deepEqual(
    await turn().apply({ target: 'autoLock', value: '30', apply: true }),
    fact('manual', 'autoLock', lock.deviceName)
  );
  assert.equal(state.location.state.focusSetting, 'autoLock');
  assert.equal(state.assistantControl.current, null);
  assert.deepEqual(writes, []);
});

test('卡片和密碼頁依目前的裝置繼續導覽，只有同一台才取代歷史紀錄', async () => {
  const first = { ...lock, deviceModel: 'ssm_touch' };
  const second = { ...first, deviceModel: 'ssm_touch_pro', deviceName: '後門', deviceUUID: 'D2' };
  const { state, turn } = setup({ app: false, devices: [first, second] });
  await turn().apply({ target: 'deviceCards', deviceName: first.deviceName });
  assert.deepEqual(
    await turn().apply({ target: 'devicePasswords', deviceName: first.deviceName }),
    fact('unsupported', 'devicePasswords', first.deviceName)
  );
  await turn().apply({ target: 'deviceCards' });
  assert.equal(state.location.state.uuid, first.deviceUUID);
  assert.equal(state.replace, true);
  await turn().apply({ target: 'devicePasswords' });
  assert.equal(state.location.state.uuid, second.deviceUUID);
  await turn().apply({ target: 'deviceCards', deviceName: first.deviceName });
  await turn().apply({ target: 'deviceCards', deviceName: second.deviceName });
  assert.equal(state.replace, false);
  await turn().apply({ target: 'devicePasswords' });
  assert.equal(state.location.state.uuid, second.deviceUUID);
  state.location = { pathname: P.accessControl.passwordDetails, search: '?uuid=D2&did=1234' };
  await turn().apply({ target: 'deviceCards' });
  assert.equal(state.location.state.uuid, second.deviceUUID);
});

test('紅外線、Hub 韌體與分享頁沿用畫面上的對象，多選時不能代選', async () => {
  const hub = { ...lock, deviceModel: 'hub_3', deviceName: 'Hub', deviceUUID: 'H1' };
  const { state, turn } = setup({
    devices: [lock, hub, { ...hub, deviceName: 'Hub2', deviceUUID: 'H2' }],
  });
  for (const pathname of Object.values(P.ir)) {
    state.location = { pathname, search: '?hub3DeviceId=H1' };
    await turn().apply({ target: 'wifi' });
    assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), hub.deviceUUID, pathname);
  }
  for (const [pathname, search] of [
    [P.hub.ssmUpgrade, '?deviceUUID=H1&ssmUUID=D1'],
    [P.doors.share, '?dids=D1'],
  ]) {
    state.location = { pathname, search };
    await turn().apply({ target: 'deviceSetting' });
    assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID, pathname);
  }
  state.location = { pathname: P.doors.share, search: '?dids=D1,H1' };
  assert.deepEqual(await turn().apply({ target: 'autoLock', value: '30', apply: true }), fact('choose', 'autoLock'));
});

test('角色、平台、機型和空間篩選在請求與執行兩端均有效', async () => {
  const { state, turn } = setup({ app: false });
  const before = turn();
  assert.ok(before.ui.pages.includes('membersRole') && before.ui.pages.includes('language'));
  assert.ok(!before.ui.pages.includes('widget') && !before.ui.pages.includes('deviceNotify'));
  assert.ok(!before.ui.settings.includes('autoLock') && !before.ui.settings.includes('sensorInterval'));
  state.gStripe.customerInfo.access = [pageNames.historys];
  state.gStripe.isOwner = false;
  state.gStripe.canRename = false;
  assert.deepEqual(await before.apply({ target: 'membersRole' }), fact('cancelled', 'membersRole'));
  assert.ok(!turn().ui.pages.includes('subscriptionPlan'));
  assert.ok(!turn().ui.pages.includes('companyName'));
  const { state: appState, turn: appTurn } = setup();
  appState.gStripe.customerInfo.employeeEmail = 'a@example.org';
  assert.ok(!appTurn().ui.pages.some((p) => p.startsWith('market')));
});

test('首頁自動選取設備或進公司首頁仍可接續交接，手動切頁和切換空間則取消', async () => {
  for (const personal of [true, false]) {
    for (const change of ['default', 'manual', 'space']) {
      const { state, turn, writes } = setup({ app: false, personal });
      const incoming = turn();
      state.location = {
        pathname: personal ? P.root : P.bizHome,
        search: personal ? '?deviceUUID=D1' : '',
        key: 'home',
        state: change === 'manual' ? null : { defaultFor: state.location.key },
      };
      if (change === 'space') state.gStripe.customerInfo.companyID = 'OTHER';
      assert.deepEqual(
        await incoming.apply({ target: 'language', value: 'ja', apply: true }),
        fact('cancelled', 'language')
      );
      const result = await incoming.apply({ target: 'language', value: null });
      if (change === 'default') {
        assert.equal(result, undefined);
        assert.equal(state.location.pathname, P.settings);
      } else {
        assert.deepEqual(result, fact('cancelled', 'language'));
        assert.equal(state.location.key, 'home');
      }
      assert.deepEqual(writes, []);
    }
  }
});

test('預設選取的設備不影響交接時的選擇，仍依最新設備名單和權限判斷', async () => {
  for (const first of ['hub_3', 'sesame_5', 'revoked']) {
    const devices = [
      { ...lock, deviceModel: first === 'revoked' ? 'hub_3' : first },
      { ...lock, deviceUUID: 'D2' },
    ];
    const { state, turn, writes } = setup({ app: false, personal: true, devices });
    const incoming = turn();
    state.location = { pathname: P.root, search: '?deviceUUID=D1', key: 'home', state: { defaultFor: 'start' } };
    if (first === 'revoked') state.gManageDevice.companyDevices = [devices[0], { ...devices[1], keyLevel: 2 }];
    const result = await incoming.apply({ target: 'autoLock', value: '30' });
    if (first === 'hub_3') {
      assert.equal(result, undefined);
      assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), 'D2');
    } else {
      assert.deepEqual(result, fact(first === 'revoked' ? 'cancelled' : 'choose', 'autoLock'));
      assert.equal(state.location.key, 'home');
    }
    assert.deepEqual(writes, []);
  }
});

test('新導覽取代舊提議和等候中的交接，已送出的回覆不能蓋掉新畫面', async () => {
  const { state, turn, links, writes } = setup();
  const old = turn();
  const code = 'a'.repeat(64);
  links.receiveAssistantLink('/assistant#' + code);
  assert.equal(links.pendingAssistantLink(), code);
  assert.deepEqual(await old.apply({ target: 'settings' }), fact('cancelled', 'settings'));
  const incoming = turn();
  links.receiveAssistantLink('/vision?deviceUUID=DOOR');
  assert.equal(links.pendingAssistantLink(), null);
  assert.equal(links.takeAssistantLink(code), false);
  assert.equal(incoming.isCurrent(), false);
  assert.deepEqual(
    await incoming.apply({ target: 'autoLock', value: '30', apply: true }),
    fact('cancelled', 'autoLock')
  );
  assert.equal(state.location.pathname, '/');
  assert.deepEqual(writes, []);
  assert.ok(turn().isCurrent());
});

test('網頁和官網交接共用導覽，只能在 App 更改的設定事先交給模型說明，分頁不補固定句', async () => {
  const { state, turn, writes } = setup({ app: false });
  for (const value of [undefined, '30']) {
    assert.ok(turn().ui.appOnly.includes('autoLock'));
    assert.equal(await turn().apply({ target: 'autoLock', value }), undefined);
    assert.equal(state.location.pathname, P.deviceSetting.index);
  }
  assert.equal(await turn().apply({ target: 'bluetoothPower', value: '4' }), undefined);
  assert.equal(await turn().apply({ target: 'deviceSetting' }), undefined);
  assert.deepEqual(writes, []);
});

test('關閉倒數和感應上鎖使用相同的開關值，不將 0 秒視為關閉指令', async () => {
  for (const target of ['autoLock', 'sensorLock']) {
    const { turn, mount, writes } = setup();
    const first = turn();
    assert.ok(first.ui.choices[target].includes('off'));
    assert.ok(!first.ui.choices[target].includes('0'));
    const applying = first.apply({ target, value: 'off', apply: true });
    mount();
    assert.deepEqual(await applying, fact('saved', target, lock.deviceName, 'off'));
    assert.deepEqual(writes, [0]);
  }
});

test('雷達距離換算後不同時，先確認裝置實際顯示的距離，寫入後回報同一刻度', async () => {
  const target = 'radarDistance';
  for (const [deviceModel, expected] of [
    ['sesame_face_3', '95'],
    ['sesame_face_2', '96'],
  ]) {
    const { turn, mount, writes } = setup({ devices: [{ ...lock, deviceModel }] });
    const pending = turn().apply({ target, value: '94', apply: true });
    mount();
    const offer = await pending;
    assert.deepEqual(writes, []);
    assert.deepEqual(offer.outcome, fact('confirm', target, lock.deviceName, expected).outcome);
    const result = await turn(offer.followUp).apply({ target, confirmed: true });
    assert.deepEqual(result, fact('saved', target, lock.deviceName, expected));
    assert.deepEqual(writes, [94]);
  }
});

const examples = [
  ['autoLock', '30', 30],
  ['language', 'ja', 'ja'],
  ['appearance', 'dark', 'dark'],
  ['profileName', '新名字', '新名字'],
  ['companyName', '新公司', '新公司'],
  ['deviceRename', '前門', '前門'],
  ['deviceNotifications', 'off', false],
  ['widget', 'on', true],
  ['sensorLock', 'immediate', 65535],
  ['sensorInterval', '250', 250],
  ['bluetoothPower', '-4', -4],
  ['triggerDelay', '3', 3, 'remote_nano'],
  ['radarDistance', '60', 60, 'sesame_face_3'],
  ['hubLed', '0', 0, 'hub_3'],
];
for (const [target, value, raw, deviceModel = lock.deviceModel] of examples) {
  test(target + ' 明確提值等候畫面，重播不再寫入，拒絕時只導覽', async () => {
    const { turn, mount, writes, state } = setup({ app: target !== 'language', devices: [{ ...lock, deviceModel }] });
    const first = turn();
    const action = { target, value, apply: true };
    const applying = first.apply(action);
    assert.deepEqual(writes, []);
    assert.equal(state.location.state.focusSetting, target);
    mount();
    const done = fact(target === 'hubLed' ? 'sent' : 'saved', target, owner(target), value);
    assert.deepEqual(await applying, done);
    assert.deepEqual(turn(first.feedback).ui.outcome, done.outcome);
    assert.deepEqual(await first.apply(action), fact('cancelled', target));
    assert.equal(await turn().apply({ target, value: null }), undefined);
    assert.equal(state.assistantControl.current, null);
    assert.deepEqual(writes, [raw]);
  });

  test(target + ' 開頁先提議，只有下一輪確認才套用本機展示的值', async () => {
    const { turn, mount, writes, state } = setup({ app: target !== 'language', devices: [{ ...lock, deviceModel }] });
    const help = await turn().apply({ target });
    assert.deepEqual(Object.keys(help), ['followUp']);
    const missing = turn(help.followUp);
    assert.deepEqual(missing.ui.offer, { target, hasValue: false });
    const again = await missing.apply({ target });
    assert.deepEqual(Object.keys(again), ['followUp']);
    assert.deepEqual(turn(again.followUp).ui.offer, { target, hasValue: false });
    const offer = await turn().apply({ target, value });
    assert.equal(state.location.state.focusSetting, target);
    assert.deepEqual(offer.outcome, fact('confirm', target, owner(target), value).outcome);
    assert.deepEqual(writes, []);
    mount(offer.followUp);
    const confirm = turn(offer.followUp);
    assert.deepEqual(confirm.ui.offer, { target, hasValue: true });
    assert.deepEqual(
      await confirm.apply({ target, confirmed: true }),
      fact(target === 'hubLed' ? 'sent' : 'saved', target, owner(target), value)
    );
    assert.deepEqual(writes, [raw]);
  });
}

test('控制項拋錯後保留未確認狀態，不重送也不建立新提議', async (t) => {
  const { turn, mount } = setup();
  const first = turn();
  const target = 'autoLock';
  const result = first.apply({ target, value: '30', apply: true });
  const error = new Error('timeout');
  const save = t.mock.fn(() => Promise.reject(error));
  mount().save = save;
  await assert.rejects(result, error);
  const next = turn(first.feedback, '？');
  assert.deepEqual(next.ui.outcome, fact('unconfirmed', target, lock.deviceName, '30').outcome);
  assert.equal(next.ui.offer, undefined);
  assert.equal(save.mock.callCount(), 1);
});

test('換頁、換人、權限變動、關閉設定、改值或資料遭替換時都不執行舊提議', async () => {
  for (const change of [
    'page',
    'owner',
    'space',
    'unmount',
    'account',
    'target',
    'request',
    'name',
    'value',
    'stale',
    'disconnect',
    'apply',
  ]) {
    const { state, turn, mount, writes, scope, native } = setup();
    const { followUp } = await turn().apply({ target: 'autoLock', value: '30' });
    mount(followUp);
    const answer = turn(followUp);
    const action = { target: 'autoLock', confirmed: true };
    const control = state.assistantControl.current;
    if (change === 'page') state.location = { ...state.location, key: 'away' };
    if (change === 'owner') state.gManageDevice.companyDevices = [{ ...lock, keyLevel: 2 }];
    if (change === 'space') state.gStripe.customerInfo.companyID = 'B';
    if (change === 'account') scope.current = () => false;
    if (change === 'unmount') state.assistantControl.current = null;
    if (change === 'target') control.deviceUUID = 'other';
    if (change === 'request') control.request = 'old';
    if (change === 'name') state.gManageDevice.companyDevices = [{ ...lock, deviceName: '其他' }];
    if (change === 'value') action.value = 'anything';
    if (change === 'stale') native.settings.autoLockSeconds = 15;
    if (change === 'disconnect') native.bleConnected = false;
    if (change === 'apply') action.apply = true;
    await answer.apply(action);
    assert.deepEqual(writes, [], change);
  }
});

test('提議期間或確認途中設備已更新，不用舊提議覆蓋新的鎖設定', async () => {
  for (const [target, key, value, changed] of [
    ['autoLock', 'autoLockSeconds', '30', 60],
    ['sensorLock', 'sensorLockSeconds', '30', 60],
    ['sensorInterval', 'sensorInterval', '250', 500],
  ]) {
    const { turn, native, mount, writes } = setup();
    native.settings[key] = target === 'sensorInterval' ? 100 : 5;
    const { followUp } = await turn().apply({ target, value });
    mount(followUp);
    const pending = turn(followUp);
    native.settings[key] = changed;
    assert.equal(turn(followUp).ui.offer, undefined, target);
    await pending.apply({ target, confirmed: true });
    assert.deepEqual(writes, [], target);
  }
});

test('直接指令與確認分開處理，沒有提議或確認時夾帶裝置都拒絕', async () => {
  const { turn, writes, mount } = setup();
  const action = { target: 'autoLock', deviceName: '玄關', value: '30', apply: true };
  const applying = turn().apply(action);
  assert.deepEqual(writes, []);
  assert.equal(mount().deviceUUID, 'D1');
  const saved = fact('saved', 'autoLock', lock.deviceName, '30');
  assert.deepEqual(await applying, saved);
  assert.deepEqual(writes, [30]);
  const confirm = { target: 'autoLock', confirmed: true };
  await turn().apply(confirm);
  const { followUp } = await turn().apply({ target: 'autoLock' });
  mount(followUp);
  await turn(followUp).apply({ ...action, confirmed: true });
  assert.equal(writes.length, 1);
  await turn(followUp).apply(confirm);
  assert.deepEqual(writes, [30]);
  const applyValue = turn(followUp).apply({ target: 'autoLock', value: '30', apply: true });
  assert.deepEqual(await applyValue, saved);
  assert.deepEqual(writes, [30, 30]);
});

test('同一台設備改口要重新確認，不因再次點名而直接寫入', async () => {
  for (const deviceName of [undefined, lock.deviceName]) {
    const { turn, writes, mount } = setup();
    const target = 'autoLock';
    const { followUp } = await turn().apply({ target, deviceName: lock.deviceName, value: '30' });
    mount(followUp);
    const replacement = await turn(followUp).apply({ target, deviceName, value: '60', apply: true });
    assert.deepEqual(writes, []);
    assert.equal(replacement.followUp.value.raw, 60);
    mount(replacement.followUp);
    await turn(replacement.followUp).apply({ target, confirmed: true });
    assert.deepEqual(writes, [60]);
  }
});

test('提議後完整指定另一把鎖時，重新解析目標，不呼叫舊控制項', async () => {
  const { turn, writes, mount } = setup({ devices: [lock, { ...lock, deviceName: '後門', deviceUUID: 'D2' }] });
  const { followUp } = await turn().apply({ target: 'autoLock', deviceName: '玄關', value: '30' });
  mount(followUp);
  const applying = turn(followUp).apply({ target: 'autoLock', deviceName: '後門', value: '30', apply: true });
  assert.deepEqual(writes, []);
  assert.equal(mount().deviceUUID, 'D2');
  await applying;
  assert.deepEqual(writes, [30]);
});

test('裝置名稱截短、省略或同時提及其他裝置時，只提議不寫入', async () => {
  for (const [input, first, second, deviceName, rename] of [
    ['幫我設定玄關2 30秒後自動上鎖', '玄關', '玄關2', '玄關'],
    ['幫我設定玄關２０ 30秒後自動上鎖', '玄關2', '玄關20', '玄關2'],
    ['Set FRONT Door 2 auto lock to 30', 'Front Door', 'Front Door 2', 'FRONT Door'],
    ['幫我設定後門 30秒後自動上鎖', '玄關', '後門', undefined],
    ['將玄關2改成大門', '玄關', '玄關2', '玄關', '大門'],
    ['把玄關改名為後門', '玄關', '後門', '玄關', '後門'],
    ['不要改玄關2，把玄關調成30秒', '玄關', '玄關2', '玄關2'],
  ]) {
    const devices = [
      { ...lock, deviceName: first },
      { ...lock, deviceName: second, deviceUUID: 'D2' },
    ];
    const { state, turn, writes, mount } = setup({ devices });
    state.location.search = '?deviceUUID=D1';
    const target = rename ? 'deviceRename' : 'autoLock';
    const pending = turn(undefined, input).apply({ target, deviceName, value: rename || '30', apply: true });
    mount();
    const result = await pending;
    assert.deepEqual(result.outcome, fact('confirm', target, result.followUp.name, rename || '30').outcome, input);
    assert.ok([first, second].includes(result.outcome.device), input);
    assert.deepEqual(writes, [], input);
  }
});

test('名稱只在同一處被包含時，完整指定、當頁省略和正常確認都能執行', async () => {
  const devices = [lock, { ...lock, deviceName: '玄關2', deviceUUID: 'D2' }];
  const { turn, mount, writes } = setup({ devices });
  for (const [input, deviceName] of [
    ['設定玄關２ 30秒', '玄關２'],
    ['調成30秒', undefined],
  ]) {
    const pending = turn(undefined, input).apply({ target: 'autoLock', deviceName, value: '30', apply: true });
    assert.equal(mount().deviceUUID, 'D2');
    await pending;
  }
  assert.deepEqual(writes, [30, 30]);
  for (const input of ['好，改成玄關', '好']) {
    const { followUp } = await turn().apply({ target: 'autoLock', deviceName: '玄關2', value: '60' });
    mount(followUp);
    const result = await turn(followUp, input).apply({
      target: 'autoLock',
      confirmed: true,
      ...(input !== '好' && { deviceName: '玄關' }),
    });
    if (input === '好') assert.deepEqual(result, fact('saved', 'autoLock', '玄關2', '60'));
    else assert.deepEqual(result, fact('cancelled', 'autoLock'));
  }
  assert.deepEqual(writes, [30, 30, 60]);
});

test('收到不支援的值仍導覽，顯示原因且不留下可以確認的提議', async () => {
  for (const [target, value] of [
    ['autoLock', '25'],
    ['bluetoothPower', '21'],
    ['sensorInterval', '750'],
  ]) {
    const { turn, state, writes } = setup();
    assert.deepEqual(await turn().apply({ target, value }), fact('invalid', target, lock.deviceName, value));
    assert.equal(state.location.state.focusSetting, target);
    assert.equal(state.assistantControl.current, null);
    assert.deepEqual(writes, []);
  }
});

test('設定值有歧義、超出欄位允許範圍時不產生可確認的提議', () => {
  const { settingValue } = loadAssistant('src/services/assistantSettings.js');
  for (const [key, value] of [
    ['autoLock', '0'],
    ['autoLock', '31'],
    ['autoLock', '030'],
    ['sensorLock', '0'],
    ['sensorLock', '65535'],
    ['sensorInterval', '301'],
    ['triggerDelay', '1'],
    ['hubLed', '101'],
    ['appearance', 'auto'],
    ['bluetoothPower', '21'],
    ['radarDistance', '-1'],
    ['profileName', '\n'],
    ['companyName', ' '],
    ['widget', 'maybe'],
    ['deviceNotifications', 'true'],
    ['deviceRename', ' 玄關'],
    ['language', 'jp'],
  ]) {
    assert.equal(settingValue(key, value), undefined, key);
  }
});

test('App 歷史返回時只忽略外殼標記，裝置或其他參數改變仍取消提議', async () => {
  for (const change of ['appHome=1', 'appHome=1&mode=other']) {
    const { turn, state, writes, mount } = setup();
    const { followUp } = await turn().apply({ target: 'autoLock', value: '30' });
    state.location.search += '&' + change;
    mount(followUp);
    await turn(followUp).apply({ target: 'autoLock', confirmed: true });
    assert.deepEqual(writes, change.includes('other') ? [] : [30]);
  }
});

test('明確指令等候畫面時改變帳號、權限、裝置、導覽或關閉氣泡，控制項就緒也不能補寫', async () => {
  for (const change of ['account', 'access', 'device', 'navigation', 'close', 'disabled']) {
    const { turn, state, native, mount, writes, scope, links } = setup();
    let active = true;
    const applying = turn().apply({ target: 'autoLock', value: '30', apply: true }, () => active);
    if (change === 'account') scope.current = () => false;
    if (change === 'access') state.gManageDevice.companyDevices = [{ ...lock, keyLevel: 2 }];
    if (change === 'device') native.settings.autoLockSeconds = 15;
    if (change === 'navigation') links.receiveAssistantLink('/vision?deviceUUID=DOOR');
    if (change === 'close') active = false;
    const control = mount();
    if (change === 'disabled') delete control.save;
    const reason = { device: 'changed', disabled: 'unavailable' }[change];
    assert.deepEqual(
      await applying,
      reason ? fact(reason, 'autoLock', lock.deviceName, '30') : fact('cancelled', 'autoLock'),
      change
    );
    assert.deepEqual(writes, [], change);
  }
});

test('只傳可用選項，清單和實際可接受的設定值一致', () => {
  const { settingValue, assistantSettings } = loadAssistant('src/services/assistantSettings.js', {
    '@/i18n': { languages: [{ code: 'ja', label: '日本語' }] },
  });
  assert.deepEqual(new Set(examples.map(([key]) => key)), new Set(assistantSettings));
  const devices = [lock, ...['remote_nano', 'sesame_face_3', 'hub_3'].map((deviceModel) => ({ ...lock, deviceModel }))];
  const app = setup({ devices }).turn().ui;
  const web = setup({ app: false }).turn().ui;
  assert.deepEqual(web.choices, { language: ['ja'], appearance: ['dark', 'light'] });
  assert.equal(app.choices.language, undefined);
  assert.deepEqual(app.choices.hubLed, { min: 0, max: 100 });
  assert.deepEqual(app.choices.radarDistance, { min: 0, max: 100 });
  assert.deepEqual(app.choices.bluetoothPower, { min: -4, max: 20 });
  assert.ok(app.choices.autoLock.includes('30') && !app.choices.autoLock.includes('0'));
  assert.ok(app.choices.sensorLock.includes('immediate') && app.choices.sensorLock.includes('off'));
  assert.deepEqual(app.choices.triggerDelay, ['0', '3']);
  for (const { settings, choices } of [web, app]) {
    for (const [target, values] of Object.entries(choices)) {
      assert.ok(settings.includes(target));
      if (!Array.isArray(values)) {
        const { min, max } = values;
        for (const value of [min - 1, max + 1, 0.5]) assert.equal(settingValue(target, String(value)), undefined);
        for (const value of [min, max])
          assert.equal(settingValue(target, String(value), { deviceModel: 'sesame_face_3' }).raw, value);
        continue;
      }
      for (const value of values) assert.equal(settingValue(target, value).code, value, target + value);
    }
  }
});

test('手動修改使舊提議失效，下一輪的明確指令可使用新控制項，未確認的提議不寫入', async () => {
  for (const direct of [false, true]) {
    const { turn, state, native, mount, writes } = setup();
    const target = 'bluetoothPower';
    const { followUp } = await turn().apply({ target });
    mount(followUp);
    native.settings.bleTxPower = 16;
    const next = turn(followUp);
    assert.equal(next.ui.offer, undefined);
    const result = next.apply({ target, value: '8', ...(direct && { apply: true }) });
    assert.notEqual(state.location.key, followUp.request);
    mount();
    if (direct) assert.deepEqual(await result, fact('saved', target, lock.deviceName, '8'));
    else assert.deepEqual((await result).outcome, fact('confirm', target, lock.deviceName, '8').outcome);
    assert.deepEqual(writes, direct ? [8] : []);
  }
});

test('多台設備不能代選，補答不能覆蓋期間手動編輯的設定，另指定設備才可切換', async () => {
  const { turn, state, mount, writes } = setup({ devices: [lock, { ...lock, deviceUUID: 'D2', deviceName: '後門' }] });
  const direct = { target: 'bluetoothPower', value: '8', apply: true };
  assert.deepEqual(await turn().apply(direct), fact('choose', direct.target));
  const { followUp } = await turn().apply({ target: direct.target, deviceName: '玄關' });
  mount(followUp);
  const pending = turn(followUp);
  assert.deepEqual(pending.ui.offer, { target: direct.target, hasValue: false });
  state.assistantControl.current = null;
  const reply = pending.apply(direct);
  assert.equal(state.location.key, followUp.request);
  assert.equal(state.assistantControl.current, null);
  assert.deepEqual(await reply, fact('changed', direct.target, lock.deviceName, '8'));
  const explicit = turn(followUp).apply({ ...direct, deviceName: '後門' });
  assert.equal(mount().deviceUUID, 'D2');
  await explicit;
  assert.deepEqual(writes, [8]);
});

test('藍牙欄位拒用斷線和未讀取的資料，裝置實際回報改變時取消寫入', async () => {
  for (const [target, value, group, key, deviceModel = lock.deviceModel] of [
    ['autoLock', '30', 'settings', 'autoLockSeconds'],
    ['sensorInterval', '250', 'settings', 'sensorInterval'],
    ['sensorLock', 'off', 'settings', 'sensorLockSeconds'],
    ['bluetoothPower', '4', 'settings', 'bleTxPower'],
    ['radarDistance', '50', 'peripheral', 'radar', 'sesame_face_3'],
    ['triggerDelay', '3', 'peripheral', 'triggerDelay', 'remote_nano'],
  ]) {
    const { native, turn, mount, writes } = setup({ devices: [{ ...lock, deviceModel }] });
    const direct = { target, value, apply: true };
    native.bleConnected = false;
    const attempt = turn();
    assert.deepEqual(await attempt.apply(direct), fact('bluetooth', target, lock.deviceName), target);
    const retry = turn(attempt.feedback, '？');
    assert.deepEqual(retry.ui.navigation, { target, status: 'opened' });
    assert.deepEqual(retry.ui.outcome, fact('bluetooth', target, lock.deviceName).outcome);
    assert.equal(retry.ui.offer, undefined);
    assert.equal(turn(retry.feedback).ui.outcome, undefined);
    native.bleConnected = true;
    const prior = native[group][key];
    delete native[group][key];
    assert.deepEqual(
      await turn().apply(direct),
      fact(target === 'bluetoothPower' ? 'unsupported' : 'loading', target, lock.deviceName),
      target
    );
    native[group][key] = prior;
    const applying = turn().apply(direct);
    native[group][key] = prior + 1;
    mount();
    assert.deepEqual(await applying, fact('changed', target, lock.deviceName, value), target);
    assert.deepEqual(writes, []);
  }
});

test('補答設定值使用原頁欄位，離頁、欄位卸載或手動改值後不能重建寫入權', async () => {
  const target = 'autoLock';
  for (const change of ['none', 'unmount', 'leave', 'manual', 'swap', 'rename']) {
    const other = { ...lock, deviceUUID: 'D2', deviceName: '後門' };
    const { turn, state, mount, writes } = setup({ devices: [lock, other] });
    const { followUp } = await turn().apply({ target, deviceName: other.deviceName });
    const control = mount(followUp);
    assert.equal(control.deviceUUID, 'D2');
    const answer = turn(followUp);
    const priorKey = state.location.key;
    assert.deepEqual(answer.ui.offer, { target, hasValue: false });
    if (change === 'unmount') delete control.save;
    if (change === 'manual') state.assistantControl.current = null;
    if (change === 'leave') state.location = { pathname: '/', key: 'away' };
    if (change === 'swap') state.location = { ...state.location, search: '?deviceUUID=D1' };
    if (change === 'rename') state.gManageDevice.companyDevices = [lock, { ...other, deviceName: '側門' }];
    const result = answer.apply({ target, value: '30', apply: true });
    if (change !== 'leave') assert.equal(state.location.key, priorKey, change);
    const reason = { none: 'saved', unmount: 'unavailable', manual: 'changed' }[change];
    assert.deepEqual(
      await result,
      reason ? fact(reason, target, other.deviceName, '30') : fact('cancelled', target),
      change
    );
    assert.deepEqual(writes, change === 'none' ? [30] : [], change);
    if (change !== 'none') assert.equal(turn(followUp).ui.offer, undefined);
  }
});

test('同型兩台只管理其中一台，仍不可猜測顧客想設定哪一台', async () => {
  for (const target of ['autoLock', 'sensorLock', 'bluetoothPower']) {
    const { turn, writes, state } = setup({
      devices: [lock, { ...lock, deviceUUID: 'D2', deviceName: '後門', keyLevel: 2 }],
    });
    const first = turn();
    assert.deepEqual(first.ui.fits[target], [0]);
    assert.ok(!first.ui.needsDevice.includes(target));
    const result = await first.apply({ target, value: '5', apply: true });
    assert.deepEqual(result.outcome, fact('confirm', target, lock.deviceName, '5').outcome);
    assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID);
    assert.deepEqual(writes, []);
  }
});

test('明確指定值和補答都可等候初次讀取，五秒後掛載不補寫', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const reply of [false, true]) {
    for (const expired of [false, true]) {
      const { turn, writes, mount, state } = setup({ autoMount: false });
      const target = 'profileName';
      const prior = reply ? (await turn().apply({ target })).followUp : undefined;
      const pending = turn(prior).apply({ target, value: '佐藤', apply: true });
      t.mock.timers.tick(expired ? 5001 : 4999);
      if (expired) {
        assert.deepEqual(await pending, fact('unavailable', target, undefined, '佐藤'));
        assert.equal(state.assistantControl.current, null);
      } else {
        mount(prior);
        assert.deepEqual(await pending, fact('saved', target, undefined, '佐藤'));
      }
      assert.deepEqual(writes, expired ? [] : ['佐藤']);
    }
  }
});

test('機型、權限與目前裝置使用同一份可用清單，名稱相同且都不支援時不會要求重選', async () => {
  const hub = { ...lock, deviceUUID: 'Hub', deviceModel: 'hub_3', deviceName: '客廳' };
  const guest = { ...lock, keyLevel: 2, deviceUUID: 'Guest' };
  const { state, turn, writes } = setup({ devices: [lock, guest, hub, { ...hub, deviceUUID: 'H2' }] });
  state.location.search = '?deviceUUID=d1';
  const start = turn();
  assert.equal(start.ui.currentDevice, lock.deviceName);
  assert.deepEqual(start.ui.fits.lockAngle, [0]);
  assert.ok(!start.ui.needsDevice.includes('lockAngle'));
  await start.apply({ target: 'lockAngle', deviceName: lock.deviceName });
  assert.equal(new URLSearchParams(state.location.search).get('deviceUUID'), lock.deviceUUID);
  state.location = { pathname: '/', key: 'hub', search: '?deviceUUID=HUB' };
  for (const args of [{}, { value: '30' }, { value: '30', apply: true }]) {
    assert.deepEqual(
      await turn().apply({ target: 'autoLock', deviceName: '客廳', ...args }),
      fact('unsupported', 'autoLock', '客廳')
    );
    assert.equal(state.location.key, 'hub');
  }
  assert.deepEqual(writes, []);
});

test('開頁後自動選取預設裝置、手動離頁或切換設備，不誤報失敗或沿用舊設備的結果', async () => {
  const { state, turn } = setup({ personal: true, devices: [lock, { ...lock, deviceName: '後門', deviceUUID: 'D2' }] });
  const list = turn();
  await list.apply({ target: 'devices' });
  state.location = { pathname: '/', search: '?deviceUUID=D1', key: 'auto', state: { defaultFor: state.location.key } };
  assert.equal(turn(list.feedback).ui.navigation, undefined);
  const first = turn();
  const result = await first.apply({ target: 'autoLock', value: '30', apply: true });
  assert.deepEqual(turn(first.feedback).ui.outcome, result.outcome);
  assert.deepEqual(result, fact('choose', 'autoLock'));
  state.location = { ...state.location, state: undefined, search: '?deviceUUID=D2' };
  const second = turn(first.feedback);
  assert.equal(second.ui.navigation, undefined);
  assert.equal(second.ui.outcome, undefined);
  const edited = await turn().apply({ target: 'autoLock', value: '60' });
  const confirm = turn(edited.followUp);
  const done = await confirm.apply({ target: 'autoLock', confirmed: true });
  assert.deepEqual(turn(confirm.feedback).ui.outcome, done.outcome);
  state.location = { ...state.location, key: 'next' };
  assert.equal(turn(confirm.feedback).ui.outcome, undefined);
});

test('直接寫入涉及多台裝置一律先問，確認時只核對原提議，不把確認句當成設備名', async () => {
  for (const [first, second, question, answer] of [
    ['後門', '玄關', '不要改玄關，把後門設成 30 秒', '好'],
    ['B', 'A', 'Set B to the same 30 s as A', 'yes, apply it'],
    ['玄關', '好', '好，把玄關調成 30 秒', '好'],
    ['15', '5', '把 15 的自動上鎖設成 30 秒，別改 5', 'OK'],
  ]) {
    const device = { ...lock, deviceName: first };
    const { turn, writes } = setup({ devices: [device, { ...lock, deviceName: second, deviceUUID: 'D2' }] });
    const target = 'autoLock';
    const proposed = await turn(undefined, question).apply({ target, deviceName: first, value: '30', apply: true });
    assert.deepEqual(proposed.outcome, fact('confirm', target, first, '30').outcome);
    assert.deepEqual(writes, []);
    const yes = turn(proposed.followUp, answer);
    assert.deepEqual(await yes.apply({ target, confirmed: true }), fact('saved', target, first, '30'));
    assert.deepEqual(writes, [30]);
  }
});

test('離線或控制項未就緒時，提議與直接寫入都不留下可執行的授權', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const direct of [true, false]) {
    const { turn, state, writes } = setup({ devices: [{ ...lock, deviceModel: 'hub_3' }], autoMount: false });
    const first = turn();
    const pending = first.apply({ target: 'hubLed', value: '50', ...(direct && { apply: true }) });
    t.mock.timers.tick(5001);
    const result = await pending;
    assert.deepEqual(result, fact('unavailable', 'hubLed', lock.deviceName, '50'));
    assert.equal(state.assistantControl.current, null);
    assert.equal(turn(first.feedback).ui.offer, undefined);
    assert.deepEqual(turn(first.feedback).ui.outcome, result.outcome);
    assert.deepEqual(writes, []);
  }
});

test('原提議在確認前失效時回報原因，不能復用已經變更的欄位', async () => {
  for (const code of ['bluetooth', 'loading', 'changed', 'unavailable']) {
    const { turn, state, native, writes } = setup();
    const first = turn();
    const { followUp } = await first.apply({ target: 'autoLock', value: '30' });
    if (code === 'bluetooth') native.bleConnected = false;
    if (code === 'loading') delete native.settings.autoLockSeconds;
    if (code === 'changed') native.settings.autoLockSeconds = 60;
    if (code === 'unavailable') delete state.assistantControl.current.save;
    const next = turn({ ...first.feedback, ...followUp }, '好');
    assert.equal(next.ui.offer, undefined);
    assert.deepEqual(next.ui.outcome, fact(code, 'autoLock', lock.deviceName, '30').outcome);
    await next.apply({ target: 'autoLock', confirmed: true });
    assert.deepEqual(writes, []);
  }
});

test('五種舊機型即使畫面可用也不允許助理代設，直接寫入和確認均不能越過限制', async () => {
  const { canAssist, assistantSettings } = loadAssistant('@/services/assistantSettings', {
    '@/services/deviceService': { isAppHome: true },
    '@/services/appBridge': { isAppShell: true },
  });
  for (const deviceModel of ['sesame_2', 'sesame_4', 'ssmbot_1', 'bike_1', 'wm_2']) {
    const device = { ...lock, deviceModel };
    const { turn, state, writes } = setup({ devices: [device] });
    for (const target of assistantSettings) assert.equal(canAssist(target, device), false, deviceModel + target);
    for (const [target, value] of examples.filter(([target]) => !general.includes(target))) {
      const first = turn();
      if (!first.ui.pages.includes(target)) continue;
      assert.deepEqual(
        await first.apply({ target, value, apply: true }),
        fact('manual', target, device.deviceName),
        deviceModel + target
      );
      assert.equal(state.assistantControl.current, null);
      assert.deepEqual(await turn(first.feedback).apply({ target, confirmed: true }), fact('cancelled', target));
    }
    assert.deepEqual(writes, []);
  }
});

test('登出直接執行，失敗時回報，從官網帶來的連結和已換頁的要求都不執行', async () => {
  const { turn, state } = setup();
  let success = true;
  let calls = 0;
  state.gAuth = {
    handleSignout: async () => {
      calls++;
      return { success };
    },
  };
  const action = { target: 'signOut', apply: true };
  assert.ok(turn().ui.pages.includes('signOut'));
  assert.equal(await turn().apply(action), undefined);
  success = false;
  assert.deepEqual(await turn().apply(action), fact('unconfirmed', 'signOut'));
  assert.equal(calls, 2);
  assert.deepEqual(await turn().apply({ target: 'signOut', handoff: true }), fact('cancelled', 'signOut'));
  const late = turn();
  state.location = { pathname: '/other', key: 'other' };
  assert.deepEqual(await late.apply(action), fact('cancelled', 'signOut'));
  assert.equal(calls, 2);
});
