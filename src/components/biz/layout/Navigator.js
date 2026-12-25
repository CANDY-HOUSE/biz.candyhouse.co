import { URLs } from '@constants/URLs';
import { MENU, PATHS, pageNames } from '@/routes/manifest';
import { Box, List } from '@mui/material';
import { ios } from '@/theme/appHomeStyle';
import { useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '../../../context/GlobalContextProvider';
import { NavigatorItem, NavigatorItemTop } from './Navigatoritem';

export default function Navigator({ location, onClick }) {
  const { t } = useTranslation();
  const { gStripe } = useContext(GlobalStateContext);
  const { customerInfo } = gStripe;
  const { isSesameApp } = customerInfo;

  const renderCategories = useMemo(() => {
    const access = Array.isArray(customerInfo.access) ? customerInfo.access : [];
    const processedAccess = access.flatMap((item) =>
      item === pageNames.devices ? [pageNames.ssmDevices, pageNames.touchDevices] : item
    );
    const has = (name) => processedAccess.includes(pageNames[name]);
    // 項目排在自己權限的位置；寫了 after 而且那個權限也在選單裡時，排在那一項後面。
    const slot = (entry) => pageNames[entry.after && has(entry.after) ? entry.after : entry.access];
    const routerParams = processedAccess
      .flatMap((id) => MENU.filter((entry) => has(entry.access) && slot(entry) === id))
      .map(({ access, label, items, router, icon }) => ({
        id: label || pageNames[access],
        name: label && t(`access.${label}`),
        items: items?.map((item) => ({ id: pageNames[item.access], router: item.router })),
        router,
        icon,
        onClick,
      }));
    const devIndex = routerParams.findIndex((item) => item.id === pageNames.developer);
    return devIndex === -1 ? [routerParams, []] : [routerParams.slice(0, devIndex), routerParams.slice(devIndex)];
  }, [customerInfo, onClick, t]);

  const renderCategoryItems = (categories) =>
    categories.map(({ id, name, items, router, icon }) => (
      <Box key={id}>
        <NavigatorItemTop items={items} id={id} name={name} icon={icon} router={router} onClick={onClick} />
      </Box>
    ));

  return (
    <List
      disablePadding
      sx={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        color: ios.label,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '16px',
        py: '8px',
        px: '12px',
      }}
    >
      <Box>
        {!isSesameApp && (
          <NavigatorItem
            to={PATHS.bizHome}
            name={t('navigator.Home')}
            icon="home"
            location={location}
            onClick={onClick}
          />
        )}
        {renderCategoryItems(renderCategories[0])}
      </Box>
      <Box>
        {renderCategoryItems(renderCategories[1])}
        {!isSesameApp && (
          <NavigatorItem
            to={URLs.intro}
            name={t('navigator.Support')}
            icon="support"
            external={true}
            location={location}
            onClick={onClick}
          />
        )}
        <NavigatorItem
          to={PATHS.settings}
          name={t('navigator.Settings')}
          icon="settings"
          location={location}
          onClick={onClick}
        />
      </Box>
    </List>
  );
}
