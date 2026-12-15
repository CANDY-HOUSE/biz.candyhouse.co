import { useContext, useMemo } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gConfig } from '@constants/gConfig';
import { textLang } from '@/components/vision/welcomeVidText';
import { IR_TYPE } from '@/pages/personal/devices/wifi-module/ir/utils/irTypes';

export const IR_WORK_TYPE = 'irLibrary';

/* 作品的电器类别：取值同遥控器的 irType，0 = 其他。顺序同添加遥控器时的类别列表 */
export const IR_CATEGORIES = [
  [IR_TYPE.AIR, 'pages.ir.list.airConditioner'],
  [IR_TYPE.TV, 'pages.ir.list.tv'],
  [IR_TYPE.LIGHT, 'pages.ir.list.light'],
  [IR_TYPE.FANS, 'pages.ir.list.fan'],
  [IR_TYPE.IPTV, 'pages.ir.list.iptv'],
  [IR_TYPE.STB, 'pages.ir.list.stb'],
  [IR_TYPE.DVD, 'pages.ir.list.dvd'],
  [IR_TYPE.PJT, 'pages.ir.list.projector'],
  [IR_TYPE.AUDIO, 'pages.ir.list.audio'],
  [IR_TYPE.AP, 'pages.ir.list.airPurifier'],
  [IR_TYPE.HW, 'pages.ir.list.waterHeater'],
  [IR_TYPE.ROBOT, 'pages.ir.list.robot'],
  [IR_TYPE.DC, 'pages.ir.list.camera'],
  [0, 'market.ir.other'],
];
export const categoryKey = (category) =>
  (IR_CATEGORIES.find(([value]) => value === category) || IR_CATEGORIES.at(-1))[1];

/* 云端认的四种语言；界面是别的语言时按英文记 */
const LANGS = ['ja', 'en', 'zh-CN', 'zh-TW'];
export const workLang = (language) => (LANGS.includes(textLang(language)) ? textLang(language) : 'en');

/* 一件作品 / 商品的一行小字：类别 · 按键数 */
export const irSummary = (t, item) =>
  `${t(categoryKey(item.category))} · ${t('market.ir.keyCount', { count: item.keys.length })}`;

/* 自己能管遥控器的 Hub 3：拥有者和管理员的（访客钥匙的云端不认） */
export const useManagedHub3s = () => {
  const { gManageDevice } = useContext(GlobalStateContext);
  const devices = gManageDevice.companyDevices;
  return useMemo(
    () =>
      devices.filter(
        (device) => device.deviceModel === gConfig.sesameDeviceModel.hub_3 && [0, 1].includes(Number(device.keyLevel))
      ),
    [devices]
  );
};
