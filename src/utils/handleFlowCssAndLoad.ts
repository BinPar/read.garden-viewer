import { LayoutTypes } from '../model/viewerSettings';

import { getState } from '../lib/state';

/**
 * Handles contents CSS urls and waits for load before calling provided callback
 * @param url CSS url
 * @param callback Callback that will be called after CSS are handled and loaded
 */
const handleFlowCssAndLoad = (url: string, callback: () => any): void => {
  const state = getState();
  if (state.layout === LayoutTypes.Flow) {
    throw new Error('No need for CSS special handler in flow layout');
  }
  if (state.loadedCssUrls.has(url)) {
    callback();
    return;
  }
  state.loadedCssUrls.add(url);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.type = 'text/css';
  const onDone = (event: Event): void => {
    link.removeEventListener('load', onDone);
    link.removeEventListener('error', onDone);
    if (event.type === 'error') {
      // Without this, a stylesheet that fails (e.g. CloudFront 403) left the
      // page loading forever
      console.error('Error loading contents styles');
      state.loadedCssUrls.delete(url);
    }
    callback();
  };
  link.addEventListener('load', onDone);
  link.addEventListener('error', onDone);
  document.head.appendChild(link);
  state.fixedStylesNodes.push(link);
  link.href = url;
};

export default handleFlowCssAndLoad;
