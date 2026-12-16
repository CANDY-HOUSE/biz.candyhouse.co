import React, { useState, useContext, useEffect, useMemo } from 'react';
import { Box, IconButton, Switch, Typography } from '@mui/material';
import { CmPay } from '@/components/biz/payment/CmPay';
import CreditCardList from '@/components/biz/payment/CreditCardList';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CmFeeLevel } from '@/components/biz/payment/CmFeeLevel';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import DeleteIcon from '@mui/icons-material/Delete';
import { CmLevelUpdate } from '@/components/biz/payment/CmLevelUpdate';
import { gUtils } from '@/utils/gUtils';
import EditableText from '@/components/EditableText';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { PATHS } from '@/routes/manifest';
import LanguageMenu from '@/components/LanguageMenu';
import { PcPage, PcRow, PcSection } from '@/components/PcGrouped';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';
import { setAppearance, useAppearance } from '@/theme/appearance';
import { iosSwitchSx } from '@/components/SettingsGroup';
import { Sheet, SheetText } from '@/components/Sheet';
import { isAppHome } from '@/services/deviceService';
import { chooseLanguage } from '@/i18n';
import useAssistantControl from '@/hooks/useAssistantControl';

export default function Settings() {
  const { gStripe, setCustomModalOpen, setModalContent } = useContext(GlobalStateContext);
  const { t, i18n } = useTranslation();
  const operationFailed = useOperationFailed();
  const navigate = useNavigate();
  const appearance = useAppearance();
  const appearanceRef = useAssistantControl('appearance', undefined, appearance, setAppearance);
  const paymentRef = useAssistantControl('paymentMethods');
  const planRef = useAssistantControl('subscriptionPlan');
  const languageRef = useAssistantControl(
    'language',
    undefined,
    i18n.language,
    isAppHome ? null : (value) => chooseLanguage(value, { reload: false })
  );
  const [paymentConfig, setPaymentConfig] = useState({
    config: {},
    isYear: false,
    time: 0,
    total: 0,
    level: 0,
  });
  const formattedPrice = useMemo(() => {
    return new Intl.NumberFormat('ja-JP').format(paymentConfig.total);
  }, [paymentConfig.total]);

  // Until the plan arrives (time is still 0) the two payment rows stay blank instead of showing 1970 and 0.
  const formattedDate = useMemo(() => {
    return paymentConfig.time ? gUtils.timeToDate(paymentConfig.time) : '';
  }, [paymentConfig.time]);

  const isShowPaymentPlan = useMemo(() => {
    // 超级公司无服务费计划入口和下次支付日期
    if (gStripe.priorityCompany.isRootUser) {
      return false;
    }
    // 其他公司 不是 owner 不用显示
    if (gStripe.isOwner) {
      return true;
    }
    return false;
  }, [gStripe.priorityCompany, gStripe.isOwner]);

  useEffect(() => {
    // 显示控件时，才需要获取卡片
    if (isShowPaymentPlan) {
      gStripe.getCardList();
      gStripe.getLevelConfig((res) => {
        if (res.success) {
          setPaymentConfig({ ...res.data });
        }
      });
    }
  }, [gStripe.priorityCompany.companyID, isShowPaymentPlan]);

  const openCmPay = (added) => {
    setCustomModalOpen(true);
    setModalContent(
      <CmPay
        gStripe={gStripe}
        submit={() => {
          if (added) added();
          else setCustomModalOpen(false);
        }}
      />
    );
  };

  /* 刪除組織前的確認：{ busy }；沒在問時是 null */
  const [deleting, setDeleting] = useState(null);
  const deleteOrg = () => {
    setDeleting({ busy: true });
    gStripe.deleteCompany((res) => {
      if (res.success) return navigate(PATHS.root);
      setDeleting({ busy: false });
      operationFailed(
        'pages/biz/settings/index.confirmDelete',
        res,
        t(
          res.code === 400
            ? 'setting.deleteOrgDowngrade'
            : res.code === 403 && res.message !== 'Forbidden'
              ? 'setting.deleteOrgLast'
              : 'setting.deleteOrgFailed'
        )
      );
    });
  };

  const openLevelUpdate = (chooseLevel) => {
    setCustomModalOpen(true);
    setModalContent(
      <CmLevelUpdate
        levelConfig={paymentConfig.config}
        clickSure={(nlevel, isYear, callback) => {
          let c = isYear ? 1 : 0;
          let plevel = Math.floor(nlevel * 2 + c);
          let isUpgrade = paymentConfig.level * 2 < plevel;
          gStripe.updateLevel({
            level: plevel,
            isUpgrade,
            cb: (_res) => {
              callback && callback();
              if (!_res.success) {
                operationFailed('pages/biz/settings/index.callUpdate', _res);
                return;
              }
              setCustomModalOpen(false);
            },
          });
        }}
        chooseLevel={chooseLevel}
        curLevel={paymentConfig.level}
      />
    );
  };

  const callUpdate = async (chooseLevel, isCancel) => {
    if (isCancel) {
      gStripe.updateLevel({
        level: 0,
        isUpgrade: false,
        isCancel: true,
        cb: (res) => {
          if (!res.success) operationFailed('pages/biz/settings/index.cancelDowngrade', res);
        },
      });
    } else {
      if (gStripe.cardList.length > 0) {
        openLevelUpdate(chooseLevel);
      } else {
        openCmPay(() => openLevelUpdate(chooseLevel));
      }
    }
  };

  const getLevel = (level) => {
    const levelName = ['Free', 'Light', 'Pro', 'Business', 'Enterprise'];
    return levelName[level];
  };

  const getNextLevelTitle = (gStripe) => {
    if (gStripe.priorityCompany.isRootUser) {
      return t('admin.settings.unlimitedPlan');
    }
    let info = paymentConfig;
    const paymentMethod = info.isYear ? t('admin.plan.yearly') : t('admin.plan.monthly');
    if (info.nextEndDate) {
      let date = new Date(parseInt(info.nextEndDate) * 1000);
      let time = t('admin.settings.date', {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
      });
      let myear = info.nextPrice % 2 === 1 ? t('admin.plan.yearly') : t('admin.plan.monthly');
      return `${getLevel(info.level)} (${paymentMethod})        ${t('admin.settings.downgradeNotice', { date: time, level: getLevel(Math.floor(info.nextPrice / 2)), method: myear })}`;
    } else {
      return `${getLevel(info.level || 0)} (${paymentMethod})`;
    }
  };

  return (
    <PcPage title={t('navigator.Settings')}>
      <PcSection>
        <PcRow label={t('admin.settings.company')}>
          <EditableText
            assistantTarget="companyName"
            style={{ fontSize: '16px', color: ios.secondaryLabel }}
            initialValue={gStripe.priorityCompany.name}
            onSave={
              gStripe.isOwner &&
              ((newValue, callback) => {
                if (!newValue || !callback) {
                  return;
                }
                gStripe.updateCompanyName(newValue, (res) => {
                  callback(res.success, res);
                  if (res.success && !gStripe.customerInfo.isSesameApp) {
                    gStripe.setCustomerInfo((prev) => {
                      return {
                        ...prev,
                        name: newValue,
                      };
                    });
                  }
                });
              })
            }
          />
          {gStripe.isOwner && (
            <IconButton color="error" size="small" sx={{ mr: '-6px' }} onClick={() => setDeleting({ busy: false })}>
              <DeleteIcon fontSize="small" />
            </IconButton>
          )}
        </PcRow>
        <PcRow
          label={t('admin.settings.currentPlan')}
          value={getNextLevelTitle(gStripe)}
          sx={{ whiteSpace: 'pre-wrap' }}
        />
        {!gStripe.priorityCompany.isRootUser && (
          <>
            <PcRow label={t('admin.settings.nextPaymentDate')} value={formattedDate} />
            <PcRow
              label={t('admin.settings.nextPaymentAmount')}
              value={paymentConfig.time ? t('admin.settings.priceWithTax', { price: formattedPrice }) : ''}
            />
          </>
        )}
      </PcSection>
      <PcSection sx={iosSwitchSx}>
        <PcRow label={t('setting.darkMode')}>
          <Switch
            ref={appearanceRef}
            checked={appearance === 'dark'}
            onChange={(event) => setAppearance(event.target.checked ? 'dark' : 'light')}
            inputProps={{ 'aria-label': t('setting.darkMode') }}
          />
        </PcRow>
      </PcSection>
      {!isAppHome && (
        <PcSection>
          <PcRow label={t('language.title')}>
            <Box ref={languageRef} sx={{ mr: '-12px' }}>
              <LanguageMenu />
            </Box>
          </PcRow>
        </PcSection>
      )}
      {isShowPaymentPlan && (
        <>
          <PcSection
            title={<span ref={paymentRef}>{t('admin.settings.paymentInfo')}</span>}
            action={
              <IconButton size="small" aria-label={t('admin.settings.paymentInfo')} onClick={() => openCmPay()}>
                <AddCircleIcon sx={{ color: ios.tint }} />
              </IconButton>
            }
          >
            {gStripe.cardList.length > 0 ? (
              <CreditCardList />
            ) : (
              <PcRow
                value={<Typography sx={{ color: ios.tint }}>{t('admin.payment.addMethod')}</Typography>}
                onClick={() => openCmPay()}
              />
            )}
          </PcSection>
          <PcSection
            title={<span ref={planRef}>{t('admin.settings.plan')}</span>}
            footer={t('admin.settings.priceNote')}
            cardSx={{ bgcolor: 'transparent', borderRadius: 0, overflow: 'visible' }}
          >
            <CmFeeLevel callUpdate={callUpdate} nextPrice={paymentConfig.nextPrice} levleInfo={paymentConfig} />
          </PcSection>
        </>
      )}
      <Sheet
        danger
        open={!!deleting}
        title={t('setting.deleteOrg')}
        confirmLabel={t('bizui.common.delete')}
        busy={deleting?.busy}
        onClose={() => setDeleting(null)}
        onConfirm={deleteOrg}
      >
        <SheetText>{t('setting.deleteOrgConfirm')}</SheetText>
      </Sheet>
    </PcPage>
  );
}
