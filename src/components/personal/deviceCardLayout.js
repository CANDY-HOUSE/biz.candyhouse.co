// 裝置卡片的版面只在這裡定義，卡片本身和卡片裡的每一列都讀這裡，不各自湊數字。
export const cardSwitchSize = 62; // 主按鈕的圓
export const cardSwitchPad = 8; // 主按鈕圓外的點擊留白
export const cardTrailingPad = 10; // 卡片右緣到右欄的距離

// 右欄一排 count 個圓鈕：圓多大、圓外留白多少、排尾補多少，讓最右那顆圓的右緣不隨顆數移動。
export const cardSwitchRow = (count = 1) => {
  const size = Math.round(cardSwitchSize * (count >= 4 ? 0.66 : count === 3 ? 0.8 : 1));
  const pad = count >= 3 ? 4 : cardSwitchPad;
  return { size, pad, endInset: cardSwitchPad - pad };
};

// 右欄：和主按鈕同寬、同位置。單一圖示落在主按鈕的中心線上；比較寬的內容向左長，右緣對齊主按鈕的圓。
export const cardTrailingSlotSx = {
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  flexShrink: 0,
  minWidth: cardSwitchSize,
  mx: `${cardSwitchPad}px`,
};

// 直向：文字（狀態圖示列 + 名稱）決定卡片上半的高度，右欄對文字置中；沒有展開列的卡片高度剛好容納主按鈕。
const cardPadY = 14;
const cardSwitchBox = cardSwitchSize + 2 * cardSwitchPad;
export const cardStatusRowHeight = 22;
export const cardNameGap = 8;
export const cardNameLineHeight = 27;
export const cardTextHeight = cardStatusRowHeight + cardNameGap + cardNameLineHeight;
export const cardTextTop = cardPadY + (cardSwitchBox - cardTextHeight) / 2;
export const cardMinHeight = cardSwitchBox + 2 * cardPadY;
