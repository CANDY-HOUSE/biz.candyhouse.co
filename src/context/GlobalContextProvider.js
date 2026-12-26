import {
  createSnackbarNotifier,
  failureMessage,
  notifyOperationFailure,
  setFailureReporter,
} from '@/services/operationFailure';
import i18n from '@/i18n';
import React, { useEffect, useMemo, useState } from 'react';

import GSnackbar from '@/components/SnackBar';
import CustomModal from '@/components/biz/CustomModal';
import { themeFor } from '@/theme/theme';
import { useAppearance } from '@/theme/appearance';
import { useMediaType } from '@hooks/useMediaType.js';
import { ThemeProvider } from '@mui/material';
import { useAuthState } from '../api/useAuthState';
import { useDeveloper } from '../api/useDeveloper.js';
import { useIotCtrl } from '../api/useIotCtrl.js';
import { useManageAuthData } from '../api/useManageAuthData.js';
import { useManageDevice } from '../api/useManageDevice';
import { useManageEmployee } from '../api/useManageEmployee';
import useManageGroup from '../api/useManageGroup.js';
import useManageSchedule from '../api/useManageSchedule.js';
import useFace3 from '../api/useFace3.js';
import { useCloudChanges } from '../api/useCloudChanges.js';
import { useStripeInfo } from '../api/useStripeInfo';
import WebSocketManager from '../websocket/WebSocketManager.ts';

export const GlobalStateContext = React.createContext({});
const GlobalContextProvider = ({ children, location }) => {
  const assistantControl = React.useRef(null);
  const gMediaType = useMediaType();
  const appearance = useAppearance();
  const [gSnackbarValue, showSnackbar] = useState({ open: false, msg: '' });
  const setSnackbarValue = useMemo(() => createSnackbarNotifier(showSnackbar), []);
  useEffect(() => {
    setFailureReporter((logScope, error, msg) =>
      notifyOperationFailure(setSnackbarValue, logScope, failureMessage(i18n.t, error, msg))
    );
    return () => setFailureReporter(null);
  }, [setSnackbarValue]);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [modalContent, setModalContent] = useState(null);
  const gAuth = useAuthState();
  const gStripe = useStripeInfo(gAuth);
  const gManageDevice = useManageDevice(gAuth, gStripe, setSnackbarValue);
  const gManageAuthData = useManageAuthData(gManageDevice, gStripe);
  const gManageEmployee = useManageEmployee(gAuth, gStripe);
  const gManageGroup = useManageGroup(gStripe);
  const gDeveloper = useDeveloper(gStripe, gAuth);
  const gIot = useIotCtrl(gAuth, gStripe, gManageDevice);
  const gSchedule = useManageSchedule(gStripe);
  const gFace3 = useFace3();
  useCloudChanges(gStripe);
  return (
    <GlobalStateContext.Provider
      value={{
        assistantControl,
        gWebSocket: WebSocketManager, // 直接使用WebSocket单例
        gAuth,
        setSnackbarValue,
        gStripe,
        location,
        gManageEmployee,
        gManageGroup,
        gIot,
        gManageDevice,
        gMediaType,
        customModalOpen,
        setCustomModalOpen,
        modalContent,
        setModalContent,
        gDeveloper,
        gManageAuthData,
        gSchedule,
        gFace3,
      }}
    >
      {children}
      <GSnackbar value={gSnackbarValue} />
      <CustomModal open={customModalOpen} onClose={() => setCustomModalOpen(false)}>
        <ThemeProvider theme={themeFor(appearance)}>{modalContent}</ThemeProvider>
      </CustomModal>
    </GlobalStateContext.Provider>
  );
};
export default GlobalContextProvider;
