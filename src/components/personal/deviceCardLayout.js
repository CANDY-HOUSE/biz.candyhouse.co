// 裝置卡片右側的版面只在這裡定義，卡片本身和卡片裡的每一列都讀這裡，不各自湊數字。
export const cardSwitchSize = 62; // 主按鈕的圓
export const cardSwitchPad = 8; // 主按鈕圓外的點擊留白，就是 MUI IconButton 的預設內距
export const cardTrailingPad = 10; // 卡片右緣到右欄的距離

// 右欄：和主按鈕同寬、同位置。單一圖示落在主按鈕的中心線上；比較寬的內容向左長，右緣對齊主按鈕的圓。
export const cardTrailingSlotSx = {
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  flexShrink: 0,
  minWidth: cardSwitchSize,
  mx: `${cardSwitchPad}px`,
};
