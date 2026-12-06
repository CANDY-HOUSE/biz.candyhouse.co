import { forwardRef, useContext, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import CfpheaderCards from '@/components/biz/CfpHeaderCards';
import CheckTable from '@/components/biz/CheckTable';
import { SheetPicks } from '@/components/Sheet';
import { gUtils } from '@/utils/gUtils';

// Add cards from the card list: first pick the readers that will take the card, then read as on a reader's own page.
// touchList / setTouchList: the picked readers. chooseOpenHold: the page asks for the reader picker to be open.
const AddIcCard = forwardRef(
  (
    {
      mdatas,
      goSet,
      addCard,
      setCsvData,
      touchList,
      setTouchList,
      chooseOpenHold,
      setChooseOpenHold,
      csvLoading,
      isShowCsv = true,
    },
    ref
  ) => {
    const { t } = useTranslation();
    const { gManageDevice, setCustomModalOpen, setModalContent } = useContext(GlobalStateContext);
    const pickTitle = t('pages.sesameAccessControlDevice.index.SelectAuthenticationDevice');

    const pickReaders = () => {
      setModalContent(
        <CheckTable
          title={pickTitle}
          data={gManageDevice.filteredAccessControlDevices.filter(
            (item) => item.stateInfo.wm2State && !touchList.some((obj) => obj.deviceUUID === item.deviceUUID)
          )}
          handleCheck={(picked) => {
            setCustomModalOpen(false);
            setChooseOpenHold(false);
            setTouchList([...picked, ...touchList]);
          }}
          isWifi={true}
        />
      );
      setCustomModalOpen(true);
    };

    useEffect(() => {
      if (chooseOpenHold) pickReaders();
      else setCustomModalOpen(false);
    }, [chooseOpenHold]);

    return (
      <CfpheaderCards
        ref={ref}
        data={gUtils.authText.fontCfpCards}
        mdatas={mdatas}
        addCard={addCard}
        goSet={goSet}
        csvData={setCsvData}
        csvLoading={csvLoading}
        isShowCsv={isShowCsv}
        disabled={touchList.length === 0}
      >
        <SheetPicks
          items={touchList.map((item) => ({ id: item.deviceUUID, name: item.deviceName }))}
          onRemove={(id) => setTouchList((current) => current.filter((item) => item.deviceUUID !== id))}
          addLabel={pickTitle}
          onAdd={pickReaders}
        />
      </CfpheaderCards>
    );
  }
);

export default AddIcCard;
