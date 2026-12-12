/* eslint-disable import/no-cycle */
import { ReadGardenEventHandler } from './events';
import { LinkProps } from './state';
import {
  FitMode,
  FontSize,
  GapMode,
  LineHeight,
  Margin,
  NewContent,
  ScrollModes,
  TextAlignModes,
  ViewerMode,
  ViewerTheme,
  Zoom,
} from './viewerSettings';

/*
SCOPES:
- [GLobal]: all viewers.
- [Fixed]: fixed contents viewer. Scrolled and Paginated.
- [Scrolled]: Scrolled viewer.
- [Paginated]: Paginated viewer.
- [Flow]: Flow viewer.
*/

export type LayoutType = 'fixed' | 'flow';

export interface ExperimentalConfig {
  /**
   * Show scrollbars
   */
  scrollbars?: boolean;
}

export interface DefaultConfig {
  /**
   * Will be the viewer mode when first displaying a content fixed book (PDF, EPUB 3 Fixed, etc)
   * and got no viewer mode set in user settings
   * @scope Fixed
   */
  initialFixedMode: ViewerMode.WithScroll | ViewerMode.Paginated;
  /**
   * Speed of the animation in milliseconds
   * representing the amount of time that will take to
   * reach de desired state
   */
  animationSpeed: number;
  /**
   * Animation inertia (or tension)
   */
  animationInertia: number;
  /**
   * The friction (or resistance) used for the movement in the scroll and animations
   */
  animationFriction: number;
  /**
   * Initial fit mode. Will be used at viewer first load.
   * @scope Fixed
   */
  initialFitMode: FitMode;
  /**
   * Initial zoom. Will be ignored if `initialFitMode` is set. Will be used at viewer first load.
   * @scope Fixed
   */
  initialZoom: number;
  /**
   * Initial font size (if it's no defined user settings)
   * @scope Flow
   */
  initialFontSize: number;
  /**
   * Initial text align for first render
   * @scope Flow
   */
  initialTextAlign: TextAlignModes;
  /**
   * Initial line height for first render
   */
  initialLineHeight: LineHeight;
  /**
   * Initial read mode for first render
   * @scope Global
   */
  initialReadMode: boolean;
  /**
   * Initial scroll mode for first render
   * @scope Scrolled
   */
  initialScrollMode: ScrollModes;
  /**
   * Initial viewer theme
   * @scope Global
   */
  initialTheme: ViewerTheme;
  /**
   * Search terms to highlight
   */
  initialSearchTerms: string[];
  /**
   * Max time between taps when double tap in `ms` (Default: `300`)
   */
  doubleTapThreshold: number;
  /**
   * Timeout before setting isClick to false
   * @scope Global
   */
  clickTimeout: number;
  /**
   * Zoom config
   * @scope Fixed
   */
  zoom: Zoom;
  /**
   * Font size config
   * @scope Flow
   */
  fontSize: FontSize;
  /**
   * Viewer margins during `read mode`
   * @scope Global
   */
  readModeMargin: Margin;
  /**
   * Viewer margins during `UI mode`
   * @scope Global
   */
  uiModeMargin: Margin;
  /**
   * Viewer padding top
   */
  paddingTop: number;
  /**
   * Viewer padding top
   */
  paddingBottom: number;
  /**
   * [Scrolled] Loaded contents number. Viewer will always try to keep this number of contents (pages)
   * loaded. If number of visible contents (pages) is bigger than this number, this number will
   * be ignored. Also, if number of total contents (pages) is lower than this number, this number
   * will be ignored.
   * @scope Scrolled
   */
  loadedContentsNumber: number;
  /**
   * Gap between columns (between one column's right text limit and next column left text limit).
   * @scope Flow
   */
  columnGap: number;
  /**
   * For small resolutions, this will be the min column gap (and horizontal padding)
   */
  minColumnGap: number;
  /**
   * Threshold for scrolling to next/prev `page` (next/prev hidden column(s)), meaning percentage of
   * new column (left or right) that must be visible to assume user wants to move to next/prev page.
   * @scope Flow
   */
  pageChangeThreshold: number;
  /**
   * Threshold for navigating to next/prev `chapter`, meaning percentage of empty column at the
   * start/end of chapter that must be visible to assume user wants to navigate to another chapter.
   * @scope Flow
   */
  chapterChangeThreshold: number;
  /**
   * Minimum characters per column. When chars per column go below this number, flow viewer will
   * @scope Flow
   * force single column mode, avoiding too narrow columns in two columns mode.
   */
  minCharsPerColumn: number;
  /**
   * Maximum characters per column. When chars per column go above this number, flow viewer
   * prevents column to grow wider and increases column gap instead.
   * @scope Flow
   */
  maxCharsPerColumn: number;
  /**
   * If `true`, viewer will display a separation between pages
   */
  showPageSeparation: boolean;
  /**
   * Debug viewer safe area flag
   */
  debugViewerSafeArea: boolean;
  /**
   * Alternates read mode on document click
   */
  toggleReadModeOnClick: boolean;
  /**
   * Disables user text selection
   */
  disableSelection?: boolean;
  /**
   * Preload order for fixed viewer with scroll
   */
  fixedViewerPreloadOrder: number[];
  /**
   * Initial content. If provided, viewer won't ask for content after setup
   */
  initialContent?: NewContent;
  /**
   * Pages slugs that shouldn't be affected by theme
   */
  themeUnaffectedSlugs?: string[];
  /**
   * Custom search highlight color
   */
  searchHighlightColor?: string;
  /**
   * When `true`, the fixed viewer automatically chooses the fit mode based on the device: fit by
   * width on tall/narrow screens (mobile) and fit by height on wide screens (desktop), so a whole
   * page is always shown while using the most screen. Recalculated on resize/rotation.
   * @scope Fixed
   */
  fixedAutoFit?: boolean;
  /**
   * When `true`, scrolling in the fixed viewer snaps to the nearest page boundary, so pages are not
   * left cut off after a scroll ("controlled scroll").
   * @scope Fixed
   */
  fixedSmartScroll?: boolean;
  /**
   * When `true`, the minimum zoom in the fixed viewer is fixed to the current fit zoom, so the user
   * cannot zoom out past the page filling the screen (avoids getting lost among many pages).
   * @scope Fixed
   */
  fixedLimitZoomOut?: boolean;
  /**
   * Desired fixed pages gap mode.
   */
  fixedPagesGap?: GapMode;
  /**
   * Will only be used if `fixedPagesGap` is set to `all` or `pairs`.
   * Gap size in pixels.
   */
  fixedPagesGapSize?: number;
  /**
   * Page separator (filete) color between fixed pages. If set, a separator line is drawn in the
   * space between pages (and the space is enabled automatically).
   * @scope Fixed
   */
  pageSeparatorColor?: string;
  /**
   * Page separator (filete) thickness in pixels for a page change (within a leaf). Defaults to `1`.
   * @scope Fixed
   */
  pageSeparatorWidth?: number;
  /**
   * Page separator (filete) thickness in pixels for a leaf change (every two pages). Usually a bit
   * thicker than `pageSeparatorWidth`. Defaults to `pageSeparatorWidth`.
   * @scope Fixed
   */
  pageSeparatorPairWidth?: number;
  /**
   * Experimental config
   */
  experimental?: ExperimentalConfig;
  /**
   * Initial links props
   */
  linksProps?: Record<string, LinkProps>;
}

export interface RequiredConfig {
  /**
   * Layout type of the content to display
   */
  layoutType: LayoutType;
  /**
   * Event handler to process the Viewer Events
   */
  eventHandler?: ReadGardenEventHandler;
  /**
   * Initial slug (book, work, etc)
   */
  slug: string;
  /**
   * Product slug (in case it's different from main slug)
   */
  productSlug?: string;
  /**
   * Initial content slug (virtual page in flow, page in fixed)
   */
  contentSlug: string;
  /**
   * CloudFront signature as query string (`Key-Pair-Id=...&Policy=...&Signature=...`).
   * When set, it is added to the CDN URLs the viewer loads (content images,
   * stylesheets and their url() references) instead of relying on signed
   * cookies, which iOS 27+ no longer sends from the mobile app WebView.
   */
  signedQuery?: string;
  /**
   * Initial font family
   */
  initialFontFamily: string;
  /**
   * Available font families
   */
  availableFontFamilies: string[];
}

export type Config = DefaultConfig & RequiredConfig;

export type InitialConfig = Partial<Config> & RequiredConfig;
