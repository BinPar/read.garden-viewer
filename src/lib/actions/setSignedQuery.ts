import { ActionDispatcher } from '../../model/actions/actionDispatcher';
import { SetSignedQuery } from '../../model/actions/global';

import { setConfig } from '../../config';
import { clearLoadableCssUrls } from '../../utils/signedUrl';

/**
 * Renews the CloudFront signature used for CDN URLs (see `signedQuery` config)
 * @param context.state Viewer state
 * @param context.action Viewer action, containing the new signature
 * @returns Partial state with updated config
 */
// eslint-disable-next-line @typescript-eslint/require-await
const setSignedQuery: ActionDispatcher<SetSignedQuery> = async ({ action }) => {
  const config = setConfig({ signedQuery: action.signedQuery });
  // Stylesheets downloaded from now on must use the new signature
  clearLoadableCssUrls();
  return { config };
};

export default setSignedQuery;
