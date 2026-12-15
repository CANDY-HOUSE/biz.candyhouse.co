import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n';
import deferredComponent, { PageLoading } from './components/deferredComponent';
import { registerAppPageCache } from './services/appPageCache';
import { storefront, storeForOrigin } from './services/storefront';

function loadBizAnalytics() {
  const id = 'G-TBR6WVCZZW';
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());
  window.gtag('config', id);
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.appendChild(script);
}

const root = ReactDOM.createRoot(document.getElementById('root'));
const mount = (element) => root.render(<React.StrictMode>{element}</React.StrictMode>);

if (storefront) {
  const connect = (event) => {
    if (event.source !== window.parent || event.data !== 'biz-chat:connect') return;
    const store = storeForOrigin(event.origin);
    if (!store) return;
    window.removeEventListener('message', connect);
    import('./StorefrontAssistant').then(({ default: StorefrontAssistant }) => {
      mount(<StorefrontAssistant store={store} origin={event.origin} />);
    });
  };
  if (window.parent !== window) window.addEventListener('message', connect);
} else {
  loadBizAnalytics();
  window.addEventListener('load', registerAppPageCache, { once: true });
  const App = deferredComponent(() => import('./App'), <PageLoading />);
  mount(<App />);
}
