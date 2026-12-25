import { Slider } from '@mui/material';
import { styled } from '@mui/material/styles';
import { ios } from '@/theme/appHomeStyle';

const IosSlider = styled(Slider)({
  height: 4,
  '& .MuiSlider-rail': { backgroundColor: ios.pressedCard, opacity: 1 },
  '& .MuiSlider-track': { border: 0 },
  '& .MuiSlider-thumb': {
    width: 28,
    height: 28,
    backgroundColor: '#fff',
    boxShadow: '0 3px 8px rgba(0,0,0,0.15), 0 0 0 0.5px rgba(0,0,0,0.04)',
    '&:hover, &.Mui-focusVisible, &.Mui-active': {
      boxShadow: '0 3px 8px rgba(0,0,0,0.2), 0 0 0 0.5px rgba(0,0,0,0.04)',
    },
  },
  '& .MuiSlider-valueLabel': { backgroundColor: 'currentColor', color: 'inherit' },
  '& .MuiSlider-valueLabelLabel': { color: '#fff' },
});

// Shared iOS-style slider for BLE power, auto-unlock radius and radar distance.
// 手指點一下或快速短撥後，iPhone 會補送一組滑鼠事件，滑桿會把同一個動作再確定一次（常是上一次的舊數值）。
// 放開手指時取消預設行為，iPhone 就不補送。
export default function LockSettingsSlider(props) {
  return <IosSlider onTouchEnd={(event) => event.preventDefault()} {...props} />;
}
