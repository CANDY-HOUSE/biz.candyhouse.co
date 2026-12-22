// utils/HXDParametersSwapper.js
export class HXDParametersSwapper {
  // 获取当前按键指令
  getAirKey(type) {
    const keyMap = {
      POWER_STATUS_ON: 0x01,
      POWER_STATUS_OFF: 0x01,
      TEMP_CONTROL_ADD: 0x06,
      TEMP_CONTROL_REDUCE: 0x07,
      MODE: 0x02,
      FAN_SPEED: 0x03,
      WIND_DIRECTION: 0x04,
      AUTO_WIND_DIRECTION: 0x05,
    };

    return keyMap[type] || 0x01;
  }

  // 模式转换
  getModeIndex(value) {
    const modeMap = {
      0x01: 0, // 自动
      0x02: 1, // 制冷
      0x03: 2, // 抽湿
      0x04: 3, // 送风
      0x05: 4, // 制热
    };
    return modeMap[value] || 0;
  }

  getModeValue(index) {
    const valueMap = {
      0: 0x01, // 自动
      1: 0x02, // 制冷
      2: 0x03, // 抽湿
      3: 0x04, // 送风
      4: 0x05, // 制热
    };
    return valueMap[index] || 0x01;
  }

  // 风速转换
  getFanSpeedIndex(value) {
    const speedMap = {
      0x01: 0, // 自动
      0x02: 1, // 低
      0x03: 2, // 中
      0x04: 3, // 高
    };
    return speedMap[value] || 0;
  }

  getFanSpeedValue(index) {
    const valueMap = {
      0: 0x01, // 自动
      1: 0x02, // 低
      2: 0x03, // 中
      3: 0x04, // 高
    };
    return valueMap[index] || 0x01;
  }

  // 风向转换
  getWindDirectionIndex(value) {
    const directionMap = {
      0x01: 0, // 向上
      0x02: 1, // 中
      0x03: 2, // 向下
    };
    return directionMap[value] || 0;
  }

  getWindDirectionValue(index) {
    const valueMap = {
      0: 0x01, // 向上
      1: 0x02, // 中
      2: 0x03, // 向下
    };
    return valueMap[index] || 0x02;
  }

  /**
   * 将解析出的命令状态转换为界面状态
   * @param {Object} parsedState - 从命令解析出的状态
   * @returns {Object} 界面状态对象
   */
  convertToUIState(parsedState) {
    if (!parsedState) {
      return null;
    }

    try {
      const uiState = {
        power: parsedState.power === 0x01,
        temperature: parsedState.temperature,
        mode: this.getModeIndex(parsedState.mode),
        fanSpeed: this.getFanSpeedIndex(parsedState.fanSpeed),
        windDirection: this.getWindDirectionIndex(parsedState.windDirection),
        autoSwing: parsedState.autoWindDirection === 0x01,
      };

      console.log('Converted to UI state:', uiState);
      return uiState;
    } catch (error) {
      console.error('Error converting to UI state:', error);
      return null;
    }
  }
}
