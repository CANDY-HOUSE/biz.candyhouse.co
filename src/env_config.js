const getConfigAwsUrl = () => {
  return 'wss://websocket.candyhouse.co/public';
};

const getConfigStripKey = () => {
  return 'pk_live_SAO5zmCNp1HfQxRkvfLU7YwS';
};

export const envConfig = {
  isDev: false,
  getConfigAwsUrl,
  getConfigAppApiUrl: () => 'https://app.candyhouse.co/prod',
  getConfigStripKey,
};
