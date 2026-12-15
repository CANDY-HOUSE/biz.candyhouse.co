const { override, addBabelPlugin, addWebpackAlias } = require('customize-cra');
const path = require('path');
const { pathToFileURL } = require('url');
const { DefinePlugin } = require('webpack');

const plugins = [
  addWebpackAlias({
    '@': path.resolve(__dirname, 'src'),
    '@context': path.resolve(__dirname, 'src/context'),
    '@constants': path.resolve(__dirname, 'src/constants'),
    '@hooks': path.resolve(__dirname, 'src/hooks'),
    '@components': path.resolve(__dirname, 'src/components'),
    '@pages': path.resolve(__dirname, 'src/pages'),
    '@personal': path.resolve(__dirname, 'src/pages/personal'),
    '@biz': path.resolve(__dirname, 'src/pages/biz'),
    '@assets': path.resolve(__dirname, 'src/assets'),
    '@utils': path.resolve(__dirname, 'src/utils'),
    '@api': path.resolve(__dirname, 'src/api'),
  }),
];

// KVS webrtc 的 npm 包发布了 lib/*.js 却没随包带 src/*.ts，source-map-loader
// 找不到对应源码映射就每次编译刷一堆告警。纯噪音，不影响功能。
// 只按"这个包 + Failed to parse source map"精确过滤——我们自己代码里真出源码
// 映射问题时照样会报出来，不会被一起吞掉。
const ignoreKvsSourceMapWarnings = (config) => {
  config.ignoreWarnings = [
    ...(config.ignoreWarnings || []),
    (warning) => {
      const msg = warning?.message || '';
      const res = warning?.module?.resource || '';
      return /Failed to parse source map/.test(msg) && /amazon-kinesis-video-streams-webrtc/.test(res + msg);
    },
  ];
  return config;
};
plugins.push(ignoreKvsSourceMapWarnings);

// Amplify runs generate-version.js before webpack. Embed that same commit in the
// running bundle; fetching version.json only tells us what is deployed now.
plugins.push((config) => {
  config.plugins.push(
    new DefinePlugin({
      'process.env.REACT_APP_GIT_HASH': JSON.stringify(
        process.env.NODE_ENV === 'production' ? require('./public/version.json').gitHash : ''
      ),
    })
  );
  return config;
});

if (process.env.REMOVE_CONSOLE === 'true') {
  plugins.push(addBabelPlugin(['babel-plugin-transform-remove-console', { exclude: ['error', 'warn'] }]));
}

module.exports = override(...plugins);

// 在静态文件前提供开发版本接口，覆盖提交、切分支和rebase后的HEAD变化。
module.exports.devServer = (createConfig) => (proxy, allowedHost) => {
  const config = createConfig(proxy, allowedHost);
  const setup = config.setupMiddlewares;
  const versionMiddleware = require('./dev-version-middleware')(__dirname);
  // Explicit opt-in for the storefront preview. Never bundle server code or credentials with the UI.
  const storefront = process.env.REACT_APP_STOREFRONT_ORIGIN;
  const chatHandler = process.env.STOREFRONT_CHAT_MIDDLEWARE;
  const chat = [];
  if (storefront && chatHandler) {
    const origin = new URL(storefront).origin;
    config.headers = { ...config.headers, 'Content-Security-Policy': `frame-ancestors ${origin}` };
    const entry = pathToFileURL(path.resolve(chatHandler)).href;
    chat.push({
      name: 'storefront-chat',
      path: '/storefront-chat',
      middleware: (req, res) =>
        import(entry)
          .then(({ handle }) => handle(req, res))
          .catch(() => res.status(503).json({ code: 'CHAT_UNAVAILABLE' })),
    });
  }
  config.setupMiddlewares = (middlewares, server) => [
    ...chat,
    { name: 'biz3-live-version', path: '/version.json', middleware: versionMiddleware },
    ...(setup ? setup(middlewares, server) : middlewares),
  ];
  return config;
};
