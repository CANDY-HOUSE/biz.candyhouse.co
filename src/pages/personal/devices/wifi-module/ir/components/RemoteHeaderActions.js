import React from 'react';
import { ButtonBase } from '@mui/material';
import { useTranslation } from 'react-i18next';

/* 标题栏右侧的文字按钮（系统导航栏的做法：主题色文字，主要操作加粗），不用图标 */
const TextAction = ({ strong = false, onClick, children }) => (
  <ButtonBase
    onClick={onClick}
    sx={{
      flexShrink: 0,
      minHeight: 36,
      px: '8px',
      borderRadius: '8px',
      fontSize: 17,
      fontWeight: strong ? 600 : 400,
      color: 'primary.main',
      whiteSpace: 'nowrap',
      '&:active': { opacity: 0.4 },
    }}
  >
    {children}
  </ButtonBase>
);

/**
 * 遥控页标题栏右侧的操作，各品类的遥控页、空调页、自学习页共用：
 *   退出学习 —— 正在学习新按键时出现
 *   保存     —— 遥控器还没保存时出现（主要操作，加粗）
 * 哪个回调没给，哪个按钮就不显示。
 */
const RemoteHeaderActions = ({ onSave, onExitLearn }) => {
  const { t } = useTranslation();
  return (
    <>
      {onExitLearn && <TextAction onClick={onExitLearn}>{t('pages.ir.remote.exitLearn')}</TextAction>}
      {onSave && (
        <TextAction strong onClick={onSave}>
          {t('pages.ir.remote.save')}
        </TextAction>
      )}
    </>
  );
};

export default RemoteHeaderActions;
