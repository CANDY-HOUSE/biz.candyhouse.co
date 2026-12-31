export const ACTION_TYPES = {
  BIZ3_KEEP_ALIVE: 'biz3KeepAlive',
  BIZ3_GET_LOGIN_INFO: 'biz3GetLoginUser',
  BIZ3_MANAGE_DEVICE: 'biz3ManageDevice',
  BIZ3_MANAGE_COMPANY: 'biz3ManageCompany',
  BIZ3_MANAGE_EMPLOYEE: 'biz3ManageEmployee',
  BIZ3_MANAGE_EMPLOYEE_GROUP: 'biz3ManageEmployeeGroup',
  BIZ3_MANAGE_EMPLOYEE_DEVICE: 'biz3ManageEmployeeDevice',
  BIZ3_MANAGE_AC_AUTHDATA: 'biz3ManageAccessCtlAuthData',
  BIZ3_MANAGE_ROLE: 'biz3ManageRole',
  BIZ3_MANAGE_DEVICE_GROUP: 'biz3ManageDeviceGroup',
  BIZ3_MANAGE_PAYMENT: 'biz3ManagePayment',
  BIZ3_GET_DEVICEEMOLOYEEKEYS: 'biz3GetDeviceEmployeeKeys',
  BIZ3_GET_DEVICEHISTORY: 'biz3GetDeviceHistory',
  BIZ3_OPERATE_IOT: 'biz3OperateIoT',
  BIZ3_LIVE: 'biz3Live',
  BIZ3_LIVE_PIECE: 'biz3LivePiece',
  BIZ3_TRIGGER_LOCKER: 'biz3TriggerLocker',
  BIZ3_INVOKE_WEBAPI: 'biz3InvokeWebAPIs',
  BIZ3_GET_BATTERY_RECORD: 'biz3GetDeviceBatteryRecord',
  BIZ3_IR_REMOTE: 'biz3IRRemote',
  BIZ3_SCHEDULE: 'biz3Schedule',
  // 视觉设备（Face3 门铃等）的云端入口，云端函数同名。请求一律发它，回包按请求的路由名回来
  VISION_DEVICE_CONTROL: 'visionDeviceControl',
  // 同一个入口的旧路由名，只在收消息时认：云端按接收方自己用的路由名推送，没有记录时退回旧名；云端删掉旧路由时一起删
  BIZ3_FACE3_QR: 'biz3Face3Qr',
  BIZ3_AI_CHAT: 'biz3AiChat',
  BIZ3_GET_HUB3_PRO_DIAG: 'biz3GetHub3ProDiag',
};

// webSocket 心跳包定时器间隔, 单位: 毫秒
export const WS_HEARTBEAT_INTERVAL_MS = 60000 * 5; // 5分钟
