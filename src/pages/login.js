import { isAppHome, deviceService } from '@/services/deviceService';
import React, { useState, useEffect, useContext, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GlobalStateContext } from '../context/GlobalContextProvider';
import { Box, ButtonBase, CircularProgress, Typography } from '@mui/material';
import { Trans, useTranslation } from 'react-i18next';
import siteIcon from '@assets/site-icon.png';
import { URLs } from '@constants/URLs';
import { gUtils } from '@/utils/gUtils';
import { biz3utils } from '@/utils/biz3utils';
import LanguageMenu from '@/components/LanguageMenu';
import { followsSystemLanguage } from '@/i18n';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { SheetField } from '@/components/Sheet';
import { ios } from '@/theme/appHomeStyle';

// The page keeps the plain page background (so the APP's top bar matches it); the field is a grey rounded box on it.
const fieldBoxSx = { bgcolor: ios.fill, borderRadius: ios.cardRadius };
const centered = { textAlign: 'center' };
const buttonSx = {
  width: '100%',
  height: 50,
  mt: '12px',
  borderRadius: ios.cardRadius,
  bgcolor: ios.tint,
  color: '#fff',
  fontSize: 17,
  fontWeight: 600,
  '&.Mui-disabled': { color: '#fff' },
};
const noteSx = { fontSize: 13, lineHeight: 1.6, color: ios.secondaryLabel, textAlign: 'center' };

const LoginIndex = () => {
  const navigate = useNavigate();
  const { gAuth, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const { t } = useTranslation(); // i18n
  const operationFailed = useOperationFailed();
  const [sending, setSending] = useState(false); // 正在请求发送验证码
  const [pagePwd, setPagePwd] = useState('');
  const [loginMail, setMail] = useState('');
  const [isVerifyCode, setVerifying] = useState(false); //判斷顯示輸入mail或顯示輸入密嗎
  const [isSigning, setIsSigning] = useState(false); //circle progress
  const [searchParams] = useSearchParams();
  const redirectPath = searchParams.get('redirect') || '/';

  // The APP's back leaves the page from the code step too, on purpose: returning to the mail step invites a second
  // login, which sends a second code and leaves the user with two mails. Only the page's own button goes back.

  // Send the verification code, then show the code step. code: the one a login link carries, entered for the user.
  const requestCode = (mail, code = '') => {
    setSending(true);
    gAuth.handleSign({
      loginMail: mail,
      cb: (resp) => {
        setSending(false);
        if (resp instanceof Error) {
          operationFailed('pages/login.requestCode', resp, t('pages.login.LoginFailed'));
          return;
        }
        setPagePwd(code);
        setVerifying(true);
      },
    });
  };

  useEffect(() => {
    const mail = searchParams.get('email')?.trim();
    const code = searchParams.get('code')?.trim();
    // A login link (?email=&code=): log in as that account, whoever is logged in now.
    if (mail && code) {
      setMail(mail);
      setSending(true);
      const signedOut = localStorage.getItem('curLogin') ? gAuth.handleSignout() : Promise.resolve();
      signedOut.then(() => requestCode(mail, code));
      return;
    }
    if (localStorage.getItem('curLogin') && !isAppHome) {
      navigate('/'); // 如果已经登录，直接跳转到首页
    }
  }, []);

  useEffect(() => {
    if (pagePwd.length === 4) {
      setIsSigning(true);
      gAuth.handleChallenge({
        pagePwd,
        cb: (resp) => {
          setIsSigning(false);
          setVerifying(false);
          if (resp instanceof Error) {
            operationFailed(
              'pages/login.LoginIndex',
              resp,
              t(resp.wrongCode ? 'pages.login.VerificationCodeIncorrect' : 'pages.login.LoginFailed')
            );
            return;
          }
          // App 内登录成功由 native 接管（关闭 webview + 刷新），无需 Web 侧跳转
          if (resp && resp.appLogin) {
            return;
          }
          gStripe.getCustomerInfo(isAppHome ? 'ch_CandyhouseMobile' : loginMail);
          navigate(redirectPath);
        },
      });
    }
  }, [pagePwd]); // eslint-disable-line react-hooks/exhaustive-deps

  // The login button and Enter in the mail field: log in, or say why not.
  const submitMail = () => {
    if (sending || !loginMail) return;
    if (gUtils.isValidEmail(loginMail)) requestCode(loginMail);
    else setSnackbarValue({ open: true, severity: 'info', msg: t('pages.login.EmailAddressFormatIsIncorrect') });
  };

  const handleOpenExternalUrl = useCallback((event, url) => {
    // Stay in the app: open in the app's web page view, like push links and the shop.
    if (isAppHome) {
      event.preventDefault();
      deviceService
        .request('openWebPage', { url })
        .catch(() => biz3utils.triggerBridge({ action: 'requestOpenExternalURL', url }));
      return;
    }
    const openedByApp = biz3utils.triggerBridge({
      action: 'requestOpenExternalURL',
      url,
    });
    if (openedByApp) {
      event.preventDefault();
    }
  }, []);

  const link = (href, appHref) => (
    <Box
      component="a"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => handleOpenExternalUrl(event, appHref)}
      sx={{ display: 'inline', color: ios.tint, textDecoration: 'none' }}
    />
  );

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', bgcolor: 'background.default' }}>
      {!followsSystemLanguage && (
        <Box sx={{ position: 'absolute', top: 12, right: 12 }}>
          <LanguageMenu />
        </Box>
      )}
      <Box sx={{ width: '100%', maxWidth: 360, mx: 'auto', px: '16px', pb: '15dvh' }}>
        <Box component="img" src={siteIcon} alt="Biz" sx={{ display: 'block', height: 72, mx: 'auto', mb: '28px' }} />
        {isVerifyCode ? (
          <>
            <Typography sx={noteSx}>{t('pages.login.EnterVerificationCode')}</Typography>
            <Box sx={{ ...fieldBoxSx, mt: '8px' }}>
              <SheetField
                autoFocus
                label={t('pages.login.EnterVerificationCode')}
                placeholder="1234"
                inputProps={{
                  inputMode: 'numeric',
                  autoComplete: 'one-time-code',
                  style: { ...centered, letterSpacing: '0.3em' },
                }}
                value={pagePwd}
                onChange={(value) => setPagePwd(value.replace(/\D/g, '').slice(0, 4))}
              />
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 50, mt: '12px' }}>
              {isSigning ? (
                <CircularProgress size={22} />
              ) : (
                <ButtonBase onClick={() => setVerifying(false)} sx={{ fontSize: 15, color: ios.tint }}>
                  {t('pages.login.ReturnToMailInput')}
                </ButtonBase>
              )}
            </Box>
          </>
        ) : (
          <>
            <Box sx={fieldBoxSx}>
              <SheetField
                type="email"
                label={t('pages.login.Email')}
                placeholder={t('pages.login.Email')}
                inputProps={{
                  inputMode: 'email',
                  autoComplete: 'email',
                  autoCapitalize: 'none',
                  autoCorrect: 'off',
                  spellCheck: false,
                  style: centered,
                }}
                value={loginMail}
                onChange={setMail}
                onEnter={submitMail}
              />
            </Box>
            <ButtonBase
              disabled={sending || !loginMail}
              onClick={submitMail}
              sx={{ ...buttonSx, opacity: loginMail ? 1 : 0.4 }}
            >
              {sending ? <CircularProgress size={22} color="inherit" /> : t('pages.login.Login')}
            </ButtonBase>
            <Typography sx={{ ...noteSx, mt: '16px' }}>
              <Trans
                i18nKey="pages.login.Agreement"
                components={[link(URLs.terms, URLs.appTerms), link(URLs.privacy, URLs.appPrivacy)]}
              />
            </Typography>
          </>
        )}
      </Box>
    </Box>
  );
};

export default LoginIndex;
