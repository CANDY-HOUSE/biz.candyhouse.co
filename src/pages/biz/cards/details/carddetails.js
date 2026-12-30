import { useState, useContext, useMemo } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CfpDgBindMember } from '@/components/biz/device/CfpDialogBindMember';
import CheckTable from '@/components/biz/CheckTable';
import { gConfig } from '@constants/gConfig';
import { wordConfig } from '@constants/wordConfig';
import { useTranslation } from 'react-i18next';
import { biz3utils } from '@/utils/biz3utils';
import useOperateIoT from '@hooks/useOperateIoT';
import { Buffer } from 'buffer';
import CardInfoDisplay, { DetailPage } from '@/components/biz/device/CardDeviceInfo';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { useCardList } from '@/hooks/useAuthLists';
import { cloudCallback } from '@/services/cloudCallback';

export default function CardDetails() {
  const [searchParams] = useSettingsSearchParams();
  const did = searchParams.get('did') || '';
  const { t } = useTranslation(); // i18n
  const { gManageAuthData, gManageDevice, setCustomModalOpen, gManageEmployee, setModalContent } =
    useContext(GlobalStateContext);
  const back = useSettingsBack();
  const [isBindMember, setIsBindMember] = useState(false);
  const { sendCmd } = useOperateIoT();
  const operationFailed = useOperationFailed();
  const cardList = useCardList();

  const cards = useMemo(() => {
    return cardList.findCardsByCardID(did.toUpperCase().replace(/-/g, '')).sort((a, b) => a.timestamp - b.timestamp);
  }, [cardList.nfcCards, did]);

  const cardDetail = useMemo(() => {
    return {
      [wordConfig.touchDeviceName]: gManageEmployee.findEmployeeById(cards[0]?.subUUID).employeeName ?? '-',
      [wordConfig.touchCertEquipment]: cards.map((it) => {
        return {
          title: gManageDevice.findTouchName(it.deviceID),
          value: it.name,
          rawData: it,
        };
      }),
    };
  }, [cards]);

  const defaultCardInfo = useMemo(() => {
    if (cards.length < 1) {
      return {};
    }
    return gManageEmployee.employees.Items.find((item) => item.subUUID === cards[0].subUUID);
  }, [gManageEmployee.employees, cards]);

  const handleOpenModal = () => {
    let value = gManageDevice.filteredAccessControlDevices.filter(
      (item) => !cards[0].uuids.some((it) => it === item.deviceUUID)
    );
    setModalContent(
      <CheckTable
        loadingAble
        title={t('pages.sesameAccessControlDevice.index.SelectAuthenticationDevice')}
        selectableRows={'multiple'}
        data={value}
        handleCheck={handleCheck}
        isWifi={true}
      />
    );
    setCustomModalOpen(true);
  };

  const handleCheck = async (items, cb) => {
    console.log('items', items);
    // 计算 卡片 uuid 的长度
    const cardID = cards[0].cardID;
    const name = cards[0].name || '';
    try {
      const payload = biz3utils.buildPayloadCardAdd({ cardID });
      for (const item of items) {
        let cmd = {
          topic: `stp${item.deviceUUID}cmd`,
          payload: Buffer.from(payload).toString('base64'),
          op: gConfig.cmdCode.SSM_OS3_CARD_ADD,
        };
        const cardItem = await gManageAuthData.waitCardChange(item.deviceUUID, cardID, () => sendCmd(cmd));
        // 加卡后，给默认名称
        const param = {
          cardID: cardItem.cardID,
          name,
          cardNameUUID: cardItem.nameUUID || '',
          timestamp: new Date().getTime(),
          cardType: cardItem.cardType || '',
          stpDeviceUUID: item.deviceUUID,
        };
        await cloudCallback((done) => gManageAuthData.updateCardName(param, done));
        if (items.length > 1) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    } catch (error) {
      operationFailed('pages/biz/cards/details/carddetails.link', error);
      cb && cb(false);
      return;
    }
    cb && cb(true);
    setCustomModalOpen(false);
  };

  const sendCardDeleteToSesameTouchPro = async (card) => {
    let cardID = biz3utils.hexStringToUint8Array(card.cardID);
    let payloadSize = 1 + cardID.length;
    let payloadU8A = new Uint8Array(payloadSize);
    payloadU8A[0] = gConfig.cmdCode.SSM_OS3_CARD_DELETE;
    payloadU8A.set(cardID, 1);
    let payload = Buffer.from(payloadU8A).toString('base64');
    let cmd = {
      topic: `stp${card.deviceID}cmd`,
      payload,
      op: gConfig.cmdCode.SSM_OS3_CARD_DELETE,
    };
    await sendCmd(cmd);
  };

  return (
    <>
      <DetailPage title={biz3utils.formatCardID(cards[0]?.cardID)} onBack={back}>
        <CardInfoDisplay
          data={cardDetail}
          onEdit={(label, newValue, index, callback) => {
            if (label === wordConfig.touchDeviceName) {
              setIsBindMember(true);
            } else if (label === wordConfig.touchCertEquipment) {
              const cardItem = cards[index] || {};
              if (newValue === cardItem?.name) {
                callback(true);
                return;
              }
              const param = {
                cardID: cardItem.cardID,
                name: newValue,
                cardNameUUID: cardItem.nameUUID || '',
                timestamp: new Date().getTime(),
                cardType: cardItem.cardType || '',
                stpDeviceUUID: cardItem.deviceID,
              };
              gManageAuthData.updateCardName(param, (resp) => callback(resp.success));
            }
          }}
          onDelete={(label, index) => {
            sendCardDeleteToSesameTouchPro(cards[index]).catch((error) =>
              operationFailed('pages/biz/cards/details/carddetails.delete', error)
            );
          }}
          onAdd={handleOpenModal}
        />
      </DetailPage>
      <CfpDgBindMember
        defaultVal={defaultCardInfo}
        ownerSubUUID={cards[0]?.subUUID}
        mOpen={isBindMember}
        handleClose={() => setIsBindMember(false)}
        handleSure={(arg, cb) => {
          const param = {
            cardID: cards[0].cardID,
            ownerSubUUID: arg?.subUUID || '',
          };
          gManageAuthData.updateCardOwner(param, (res) => {
            cb(res.success);
            if (res.success) setIsBindMember(false);
          });
        }}
      />
    </>
  );
}
