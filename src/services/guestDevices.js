// 這台 APP 在未登入時（安裝身份）持有的裝置帳本。只存搬移用的資料，藍牙密鑰留在原生的金鑰儲存區。
const storageKey = 'appGuestDevices';
export const guestDevices = () => JSON.parse(localStorage.getItem(storageKey) || '[]');
// 雲端上次確認這個未登入的安裝沒有裝置
const emptyKey = 'appGuestEmpty';
export const guestHadNoDevices = () => localStorage.getItem(emptyKey) === '1';
export const forgetGuestEmpty = () => localStorage.removeItem(emptyKey);
const save = (items) => localStorage.setItem(storageKey, JSON.stringify(items));
const row = (subUUID, { deviceUUID, deviceName, keyLevel, orderKey }) => ({
  subUUID,
  deviceUUID,
  deviceName,
  keyLevel,
  orderKey,
});

// 以雲端清單取代同一身份的列
export function rememberGuestDevices(subUUID, devices) {
  if (!subUUID) return;
  save([
    ...guestDevices().filter((item) => item.subUUID !== subUUID),
    ...devices.filter((device) => device.subUUID === subUUID).map((device) => row(subUUID, device)),
  ]);
  if (devices.length) forgetGuestEmpty();
  else localStorage.setItem(emptyKey, '1');
}

export function rememberGuestDevice(subUUID, device) {
  if (!subUUID) return;
  const previous = guestDevices();
  if (previous.some((item) => item.subUUID === subUUID && item.deviceUUID === device.deviceUUID)) return;
  save([...previous, row(subUUID, device)]);
}

export function forgetGuestDevice(item) {
  save(guestDevices().filter((saved) => saved.subUUID !== item.subUUID || saved.deviceUUID !== item.deviceUUID));
}

// 登入後把安裝身份持有的鑰匙帶進帳號：帳本中不屬於這個帳號的列，依來源身份每 20 把一批上傳。
// 雲端逐把回報，每一把必在三者之一（deviceKey(deviceUUID) 向原生取鑰匙，upload(keys, source) 回這三個清單）：
//   uploaded 帶進帳號了：從帳本移除。
//   rejected 雲端的定論（鑰匙已作廢，例如鎖重置過）：從帳本移除，不再重送，連同原因交回（只說這一次）。
//   failed   這一次沒做成：留在帳本，下次再送，連同原因交回。向原生取不到鑰匙的也歸在這裡，原因是原生給的。
// rejected、failed 的 error 是 { reason: 原因碼, message: 原文 }。
// 某一批請求失敗、或回覆漏報了某一把：那一批的帳本不動，到此為止；錯誤原樣放在回傳的 error，
// 前面幾批已經生效的 carried、rejected、failed 照樣交回。
export async function carryInstallationKeys({ account, deviceKey, upload, isCurrent }) {
  const rows = guestDevices().filter((item) => item.subUUID !== account);
  const outcome = { carried: 0, rejected: [], failed: [] };
  try {
    for (const source of new Set(rows.map((item) => item.subUUID))) {
      const held = [];
      for (const item of rows.filter((candidate) => candidate.subUUID === source)) {
        if (!isCurrent()) return outcome;
        try {
          const { deviceName, keyLevel, orderKey } = item;
          held.push({ item, key: { ...(await deviceKey(item.deviceUUID)), deviceName, keyLevel, orderKey } });
        } catch (error) {
          outcome.failed.push({ item, error });
        }
      }
      for (let offset = 0; offset < held.length; offset += 20) {
        if (!isCurrent()) return outcome;
        const batch = held.slice(offset, offset + 20);
        const result = await upload(
          batch.map(({ key }) => key),
          source
        );
        const told = (list, deviceUUID) => list.find((entry) => entry.deviceUUID.toUpperCase() === deviceUUID);
        const verdicts = batch.map(({ item, key }) => {
          const deviceUUID = key.deviceUUID.toUpperCase();
          const verdict = {
            item,
            carried: result.uploaded.includes(deviceUUID),
            rejected: told(result.rejected, deviceUUID),
            failed: told(result.failed, deviceUUID),
          };
          if (!verdict.carried && !verdict.rejected && !verdict.failed)
            throw new Error(`uploadKeys reply does not report ${deviceUUID}`);
          return verdict;
        });
        for (const { item, carried, rejected, failed } of verdicts) {
          if (carried || rejected) forgetGuestDevice(item);
          if (carried) outcome.carried++;
          else if (rejected)
            outcome.rejected.push({ item, error: { reason: rejected.reason, message: rejected.message } });
          else outcome.failed.push({ item, error: { reason: failed.reason, message: failed.message } });
        }
      }
    }
  } catch (error) {
    outcome.error = error;
  }
  return outcome;
}

export function preserveGuestDevices(clear) {
  const saved = localStorage.getItem(storageKey);
  clear();
  if (saved) localStorage.setItem(storageKey, saved);
}
