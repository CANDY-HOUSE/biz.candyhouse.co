import deferredComponent from '@/components/deferredComponent';
import { ModalSheet, NameSheet } from '@/components/Sheet';
import { appTabBarHeight, appTabPaths } from '@/services/appNavigation';
import { isAppHome } from '@/services/deviceService';
import { ios, pullDownMenuSx } from '@/theme/appHomeStyle';
import siteIcon from '@assets/site-icon.png';
import { URLs } from '@constants/URLs';
import { GlobalStateContext } from '@context/GlobalContextProvider.js';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import KeyboardDoubleArrowLeftRoundedIcon from '@mui/icons-material/KeyboardDoubleArrowLeftRounded';
import MenuIcon from '@mui/icons-material/Menu';
import PersonIcon from '@mui/icons-material/Person';
import SpaceDashboardIcon from '@mui/icons-material/SpaceDashboard';
import {
  AppBar,
  Box,
  ButtonBase,
  Drawer,
  GlobalStyles,
  Grid2,
  IconButton,
  List,
  ListItem,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
} from '@mui/material';
import Divider from '@mui/material/Divider';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import PrivateRoute from './Auth/PrivateRoute.js';
import BuildInfoBar from './BuildInfoBar.js';
import Navigator from './Navigator.js';
import WsStatusIndicator from '@/components/WsStatusIndicator.js';
import { useTranslation } from 'react-i18next';
import { PATHS, routeOf } from '@/routes/manifest';
import { GroupedSurface } from '@/components/SettingsGroup';
const CSUserSearchDialog = deferredComponent(() => import('@/components/cs/CSUserSearchDialog.js'));
const RepairCsv = deferredComponent(() => import('@/components/cs/RepairCsv.js'));
const YamatoShippingCsv = deferredComponent(() => import('@/components/cs/YamatoShippingCsv.js'));
const OrderDocumentSearch = deferredComponent(() => import('@/components/cs/OrderDocumentSearch.js'));
/* 客服的内部工具：账号菜单里各一项，标题只在这里给。有 path 的是整頁，點了前往該頁；有 tools 的是一組，點了展開或收起；其餘在彈窗裡打開 */
const csTools = [
  { title: 'cs.userSearch.title', View: CSUserSearchDialog },
  { title: 'cs.worldMap.title', path: PATHS.worldMap },
  {
    title: 'cs.others',
    tools: [
      { title: 'cs.repair.title', View: RepairCsv },
      { title: 'cs.shipping.title', View: YamatoShippingCsv },
      { title: 'cs.orderDocument.title', View: OrderDocumentSearch },
    ],
  },
];

const navCollapsedKey = 'pcNavCollapsed';

/* 浏览器侧栏收缩与否记在本机；localStorage 在无痕/禁用存储时会抛，读不到就展开 */
const savedNavCollapsed = () => {
  try {
    return localStorage.getItem(navCollapsedKey) === '1';
  } catch {
    return false;
  }
};

const Layout = () => {
  const navigate = useNavigate();
  const { gAuth, gStripe, gMediaType, gManageEmployee, setSnackbarValue } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [csTool, setCsTool] = useState(null);
  const [csGroup, setCsGroup] = useState('');
  const isMobile = gMediaType.isMobile;

  const [navCollapsed, setNavCollapsed] = useState(savedNavCollapsed);
  const collapseNav = (collapsed) => {
    setNavCollapsed(collapsed);
    try {
      localStorage.setItem(navCollapsedKey, collapsed ? '1' : '0');
    } catch {
      /* 存不下就只在本次页面内生效 */
    }
  };
  const menuWidth = navCollapsed ? '0px' : '232px';
  const headerHeight = '60px';

  const [anchorEl, setAnchorEl] = useState(null);
  const [open, setOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [newCompany, setNewCompany] = useState('');
  const handleOpen = () => setOpen(true);
  const handleClose = () => setOpen(false);
  const location = useLocation();
  const appTab = isAppHome && appTabPaths.includes(location.pathname);
  const route = routeOf(location.pathname);
  const pcCards = !isAppHome && !!route?.pcCard;
  const groupedBackground = pcCards || !!route?.grouped;
  // 頁面從哪裡開始：瀏覽器頂欄之下，卡片頁再留 8px
  const pageTop = pcCards ? `calc(${headerHeight} + 8px)` : headerHeight;

  const toggleDrawer = (open) => (event) => {
    if (event && event.type === 'keydown' && (event.key === 'Tab' || event.key === 'Shift')) {
      return;
    }
    setDrawerOpen(open);
  };

  useEffect(() => {
    if (open) {
      setNewCompany('');
    }
  }, [gStripe.customerInfo.name, open]);

  // 從瀏覽器進 Biz 的使用者一個組織都沒有（清單讀回來只有個人空間）時，替使用者建一個，和「組織を作る」同一條路。
  // APP 內、只從商城被帶來登入的人不會到這個畫面，不建。一次載入只試一次，失敗的原因照一般請求顯示。
  const demoRequested = useRef(false);
  useEffect(() => {
    const [personal, ...organizations] = gStripe.companies;
    if (isAppHome || demoRequested.current) return;
    if (!personal?.isSesameApp || !personal.employeeEmail || organizations.length > 0) return;
    demoRequested.current = true;
    // 名稱四種語言都是「Demo 組織」，建立時寫進資料，之後使用者可以自己改。
    gStripe.addCompany(t('company.demo'), personal.employeeEmail, personal.subUUID);
  }, [gStripe.companies]);

  const SidebarContent = useMemo(() => {
    return ({ onItemClick, onCollapse }) => (
      <>
        <List disablePadding sx={{ position: 'relative' }}>
          <ListItem
            component={'a'}
            style={{ textDecoration: 'none', color: '#111111', height: headerHeight }}
            sx={{ pl: '24px', cursor: 'pointer' }}
            onClick={() => {
              window.open(URLs.url, '_blank');
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
              <img src={siteIcon} width={30} height={30} alt="" />
            </Box>
          </ListItem>
          {onCollapse && (
            <IconButton
              onClick={onCollapse}
              aria-label={t('bizui.common.close')}
              sx={{
                position: 'absolute',
                right: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: ios.secondaryLabel,
                '&:hover': { bgcolor: ios.fill },
              }}
            >
              <KeyboardDoubleArrowLeftRoundedIcon sx={{ fontSize: 22 }} />
            </IconButton>
          )}
        </List>
        <Navigator location={location} onClick={onItemClick} />
      </>
    );
  }, [location.pathname, headerHeight, t]);

  return (
    <PrivateRoute>
      {!isAppHome && (
        <GlobalStyles
          styles={{ html: { scrollPaddingTop: headerHeight, scrollPaddingBottom: 'var(--assistant-inset, 0px)' } }}
        />
      )}
      {groupedBackground && <GroupedSurface />}
      <Box>
        <Grid2 key={appTab ? location.pathname : undefined} container>
          <AppBar
            position="fixed"
            elevation={0}
            sx={{
              color: ios.label,
              backgroundColor: 'var(--page-bar)',
              backdropFilter: 'saturate(180%) blur(20px)',
              WebkitBackdropFilter: 'saturate(180%) blur(20px)',
              width: isMobile ? '100%' : `calc(100% - ${menuWidth})`,
              transition: 'width 0.2s ease',
              display: isAppHome ? 'none' : 'block',
            }}
          >
            <Toolbar
              variant="dense"
              sx={{
                width: '100%',
                justifyContent: 'space-between',
                alignItems: 'center',
                height: headerHeight,
                minHeight: 'unset',
              }}
            >
              <Box sx={{ display: 'inline-flex' }}>
                {isMobile && (
                  <IconButton
                    edge="start"
                    color="inherit"
                    aria-label={t('bizui.common.menu')}
                    onClick={toggleDrawer(true)}
                  >
                    <MenuIcon />
                  </IconButton>
                )}
                {!isMobile && navCollapsed && (
                  <IconButton
                    edge="start"
                    color="inherit"
                    aria-label={t('bizui.common.menu')}
                    onClick={() => collapseNav(false)}
                  >
                    <MenuIcon />
                  </IconButton>
                )}
              </Box>
              <ButtonBase
                onClick={(event) => setAnchorEl(event.currentTarget)}
                aria-haspopup="menu"
                aria-expanded={Boolean(anchorEl)}
                sx={{
                  minWidth: 0,
                  height: 40,
                  pl: '14px',
                  pr: '8px',
                  borderRadius: '20px',
                  transition: 'background-color 0.2s ease',
                  bgcolor: anchorEl ? ios.fill : 'transparent',
                  '&:hover': { bgcolor: ios.fill },
                }}
              >
                <Typography
                  sx={{
                    minWidth: 0,
                    fontSize: 15,
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {gStripe.customerInfo?.name || ''}
                </Typography>
                <WsStatusIndicator />
                <KeyboardArrowDownRoundedIcon
                  sx={{
                    fontSize: 22,
                    color: ios.secondaryLabel,
                    transform: anchorEl ? 'rotate(180deg)' : 'none',
                    transition: `transform 0.3s ${ios.spring}`,
                  }}
                />
              </ButtonBase>
              <Menu
                id="basic-menu"
                anchorEl={anchorEl}
                open={Boolean(anchorEl)}
                onClose={() => {
                  setAnchorEl(null);
                }}
                MenuListProps={{ 'aria-labelledby': 'basic-button' }}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{
                  paper: {
                    sx: { ...pullDownMenuSx, minWidth: 260 },
                  },
                }}
              >
                {gStripe.companies.map((row, _index) => (
                  <Box key={row.companyID}>
                    <MenuItem
                      value={row.companyID}
                      onClick={(_e) => {
                        localStorage.setItem('curLogin', row.companyID);
                        gStripe.getCustomerInfo(row.companyID);
                        setAnchorEl(null);
                        navigate(row.isSesameApp ? PATHS.root : PATHS.bizHome);
                      }}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        padding: '8px 16px',
                      }}
                    >
                      {/* 选中标记区域 - 固定宽度 */}
                      <Box
                        sx={{
                          width: '24px',
                          display: 'flex',
                          justifyContent: 'center',
                          marginRight: '8px',
                        }}
                      >
                        {row.companyID === gStripe.customerInfo.companyID &&
                          !gStripe.customerInfo?.tag?.includes('ゲスト') && (
                            <CheckIcon sx={{ fontSize: 20, color: ios.tint }} />
                          )}
                      </Box>
                      {/* 头像区域 - 固定宽度 */}
                      <Box
                        sx={{
                          width: '24px', // 固定宽度
                          marginRight: '8px',
                          display: 'flex',
                          justifyContent: 'center',
                        }}
                      >
                        {row.isSesameApp ? (
                          <PersonIcon sx={{ color: ios.secondaryLabel, fontSize: '22px' }}></PersonIcon>
                        ) : (
                          <SpaceDashboardIcon sx={{ color: ios.secondaryLabel, fontSize: '20px' }} />
                        )}
                      </Box>
                      {/* 文本内容 */}
                      <Typography>{row.name}</Typography>
                    </MenuItem>
                  </Box>
                ))}
                <MenuItem
                  onClick={() => {
                    handleOpen();
                  }}
                  sx={{ paddingLeft: '50px' }}
                >
                  <AddIcon sx={{ fontSize: '14px', mr: '5px' }} />
                  {t('company.add')}
                </MenuItem>
                <Divider />
                {/* CS */}
                {!!gStripe.customerInfo?.isCS &&
                  csTools
                    .flatMap((tool) => [
                      tool,
                      ...(tool.title === csGroup ? tool.tools.map((inner) => ({ ...inner, inner: true })) : []),
                    ])
                    .map((tool) => (
                      <MenuItem
                        key={tool.title}
                        sx={{ padding: tool.inner ? '10px 50px 10px 66px' : '10px 50px' }}
                        onClick={() => {
                          if (tool.tools) return setCsGroup(tool.title === csGroup ? '' : tool.title);
                          setAnchorEl(null);
                          if (tool.path) navigate(tool.path);
                          else setCsTool(tool);
                        }}
                      >
                        {t(tool.title)}
                        {tool.tools && (
                          <KeyboardArrowDownRoundedIcon
                            sx={{
                              fontSize: '18px',
                              ml: '4px',
                              transform: tool.title === csGroup ? 'rotate(180deg)' : 'none',
                            }}
                          />
                        )}
                      </MenuItem>
                    ))}
                {/* 退出 */}
                <MenuItem
                  sx={{ padding: '10px 50px', color: ios.red }}
                  onClick={() => {
                    gAuth.handleSignout();
                  }}
                >
                  {t('setting.logout')}
                </MenuItem>
              </Menu>
            </Toolbar>

            {/* 新增公司 */}
            <NameSheet
              open={open}
              title={t('company.add')}
              value={newCompany}
              onChange={setNewCompany}
              placeholder={t('company.name')}
              busy={isPending}
              canConfirm={newCompany !== ''}
              confirmLabel={t('company.register')}
              dismissable={false}
              onClose={() => {
                setOpen(false);
                setAnchorEl(null);
              }}
              onConfirm={() => {
                setIsPending(true);
                gStripe.addCompany(
                  newCompany,
                  gStripe.customerInfo.employeeEmail,
                  gStripe.customerInfo.subUUID,
                  (res) => {
                    setIsPending(false);
                    if (!res.success) return;
                    handleClose();
                    setNewCompany('');
                  }
                );
              }}
            />
          </AppBar>
          {!isMobile && !isAppHome ? (
            <Grid2
              className="Navi"
              sx={{
                height: '100%',
                width: '232px',
                transform: navCollapsed ? 'translateX(-100%)' : 'none',
                visibility: navCollapsed ? 'hidden' : 'visible',
                transition: 'transform 0.2s ease, visibility 0.2s',
                position: 'fixed',
                left: '0px',
                top: '0px',
                display: 'flex',
                flexDirection: 'column',
                bgcolor: ios.sidebar,
              }}
            >
              <SidebarContent onCollapse={() => collapseNav(true)} />
              <BuildInfoBar />
            </Grid2>
          ) : (
            <Drawer
              anchor="left"
              open={isMobile && drawerOpen}
              onClose={toggleDrawer(false)}
              PaperProps={{
                sx: {
                  overflowY: 'auto',
                  '&::-webkit-scrollbar': {
                    display: 'none',
                  },
                  scrollbarWidth: 'none',
                  msOverflowStyle: 'none',
                },
              }}
            >
              <Box sx={{ width: 250, minHeight: '100%', display: 'flex', flexDirection: 'column' }} role="presentation">
                <SidebarContent onItemClick={isMobile ? toggleDrawer(false) : undefined} />
                <BuildInfoBar />
              </Box>
            </Drawer>
          )}

          <Grid2
            className="child"
            sx={{
              /* 頁面的一屏高和頂欄佔掉的高度：瀏覽器裡在這裡宣告；APP 裡由 AppFrame 給 */
              ...(!isAppHome && {
                '--page-viewport-height': `calc(100dvh - var(--assistant-inset, 0px) - ${pageTop})`,
                '--page-header-offset': headerHeight,
                marginBottom: 'var(--assistant-inset, 0px)',
              }),
              marginTop: isAppHome ? 0 : pageTop,
              marginLeft: isMobile || isAppHome ? '0' : menuWidth,
              width: isMobile || isAppHome ? '100%' : `calc(100% - ${menuWidth})`,
              transition: 'margin-left 0.2s ease, width 0.2s ease',
              minHeight: 'var(--page-viewport-height)',
              minWidth: 0,
              position: appTab ? 'relative' : undefined,
              // 浮動的分頁列蓋在內容上：留出這段，最後幾列才捲得到它上方
              pb: appTab ? `calc(${appTabBarHeight}px + env(safe-area-inset-bottom))` : undefined,
            }}
          >
            <Outlet />
          </Grid2>
        </Grid2>
        <ModalSheet open={Boolean(csTool)} maxWidth="sm" onClose={() => setCsTool(null)}>
          {csTool && (
            <csTool.View
              title={t(csTool.title)}
              gManageEmployee={gManageEmployee}
              setSnackbarValue={setSnackbarValue}
            />
          )}
        </ModalSheet>
      </Box>
    </PrivateRoute>
  );
};

export default Layout;
