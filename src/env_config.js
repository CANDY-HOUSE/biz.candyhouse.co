const getConfigAwsUrl = () => {
  return 'wss://82q6nuplv0.execute-api.ap-northeast-1.amazonaws.com/public';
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
