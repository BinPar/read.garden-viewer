/* eslint-disable no-param-reassign */
import { DispatchAPIAction } from '../../model/actions/common';
import { FixedState, State } from '../../model/state';
import { FitMode, LayoutTypes } from '../../model/viewerSettings';
import navigateToContentSlug from '../../utils/navigateToContentSlug';
import setCSSProperty from '../../utils/setCSSProperty';
import { updateState } from '../state';
import { addOnChangeEventListener } from '../state/stateChangeEvents';
import getMinAndMaxScroll from './getMinAndMaxScroll';
import getScrollFromContentSlug from './getScrollFromContentSlug';
import interpolate from './interpolate';
import {
  scale,
  left,
  top,
  scroll,
  altScroll,
  zoom,
  leftCorrector,
  topCorrector,
  resetInterpolationValues,
} from './interpolationValues';
import recalculateCurrentPage, { resetLastPage } from './recalculateCurrentPage';
import scrollController, { reCalcScrollLimits } from './scrollController';

let unmountAnimationsHandler = (): void => {};

const animationController = (state: State, dispatch: DispatchAPIAction): void => {
  let zoomUpdatedByApplyCSSProps = false;
  const interpolationValues = [
    scale,
    left,
    top,
    scroll,
    altScroll,
    zoom,
    leftCorrector,
    topCorrector,
  ];

  if (state.layout === LayoutTypes.Fixed) {
    zoom.target = state.zoom;
    zoom.current = state.zoom;
  }

  updateState({
    animate: false,
    animating: false,
    interpolationValues,
  });

  const applyCSSProps = (): void => {
    const targetScale =
      state.layout === LayoutTypes.Flow
        ? Math.abs(scale.current)
        : Math.abs(scale.current * zoom.current);
    const computedScroll = scroll.current * targetScale;
    const computedAltScroll = altScroll.current * targetScale;
    const scrollLeft =
      left.current +
      leftCorrector.current +
      (state.scrollMode === 'horizontal' ? computedScroll : computedAltScroll);
    const scrollTop =
      top.current +
      topCorrector.current +
      (state.scrollMode === 'vertical' ? computedScroll : computedAltScroll);
    setCSSProperty('scale', `${targetScale}`);
    setCSSProperty('horizontal-translate', `${scrollLeft}px`);
    setCSSProperty('vertical-translate', `${scrollTop}px`);
    if (state.scrollerNode) {
      updateState({ updatingScroller: true });
      if (state.scrollMode === 'horizontal' && state.totalWidth) {
        state.scrollerNode.scrollLeft = -1 * scroll.current;
        setCSSProperty(
          'prev-chapter-navigation-opacity',
          state.scrollerNode.scrollLeft < state.containerWidth ? '1' : '0',
        );
        setCSSProperty(
          'next-chapter-navigation-opacity',
          state.scrollerNode.scrollLeft + state.containerWidth >
            state.scrollerNode.scrollWidth - state.containerWidth * 0.9
            ? '1'
            : '0',
        );
      } else if (state.scrollMode === 'vertical' && state.totalHeight) {
        state.scrollerNode.scrollTop = -1 * scroll.current;
        setCSSProperty(
          'prev-chapter-navigation-opacity',
          state.scrollerNode.scrollTop < state.containerHeight ? '1' : '0',
        );
        setCSSProperty(
          'next-chapter-navigation-opacity',
          state.scrollerNode.scrollTop + state.containerHeight >
            state.scrollerNode.scrollHeight - state.containerHeight * 0.9
            ? '1'
            : '0',
        );
      }
      // Remember the position we just set, so onScroll can ignore this programmatic update and only
      // react to genuine user scrolls (e.g. dragging the scrollbar).
      state.scrollerSync =
        state.scrollMode === 'vertical'
          ? state.scrollerNode.scrollTop
          : state.scrollerNode.scrollLeft;
      window.requestAnimationFrame(() => {
        if (state.updatingScroller) {
          updateState({ updatingScroller: false });
        }
      });
    }
    zoomUpdatedByApplyCSSProps = true;
    updateState({ scrollLeft, scrollTop, scale: targetScale, zoom: zoom.current });
    zoomUpdatedByApplyCSSProps = false;
  };

  const interpolateToTargetValues = (): void => {
    if (interpolationValues.filter((value) => interpolate(state, value)).length > 0) {
      applyCSSProps();
      // Execute the interpolation
      window.requestAnimationFrame(() => {
        recalculateCurrentPage(state, scroll.current, true);
        interpolateToTargetValues();
      });
    } else {
      applyCSSProps();
      if (state.scrollMode === 'horizontal' || state.scrollMode === 'vertical') {
        recalculateCurrentPage(state, scroll.current);
      }
      updateState({
        animating: false,
      });
      if (!state.dragging) {
        setCSSProperty('pointer-events', 'auto');
        setCSSProperty('user-select', 'auto');
      }
    }
  };

  const executeTransitions = (instant = false): void => {
    if (!state.animate || instant) {
      interpolationValues.forEach((value) => {
        value.current = value.target;
      });
      applyCSSProps();
    } else if (
      interpolationValues.find((value) => value.forceUpdate || value.target !== value.current) &&
      !state.animating
    ) {
      updateState({
        animating: true,
      });
      interpolateToTargetValues();
    }
  };

  // Reference page size for fitting.
  const refWidth = (): number =>
    (state.config.fixedAutoFit && (state as FixedState).typicalWidth) ||
    (state as FixedState).maxWidth;
  const refHeight = (): number =>
    (state.config.fixedAutoFit && (state as FixedState).typicalHeight) ||
    (state as FixedState).maxHeight;

  // Resolves the fit mode to apply.
  const getEffectiveFitMode = (): FitMode | undefined => {
    const configuredFitMode = (state as FixedState).fitMode;
    if (
      configuredFitMode !== undefined &&
      state.config.fixedAutoFit &&
      state.layout === LayoutTypes.Fixed &&
      refWidth() &&
      refHeight() &&
      state.containerWidth &&
      state.containerHeight
    ) {
      const screenAspect = state.containerWidth / state.containerHeight;
      const pageAspect = refWidth() / refHeight();
      return screenAspect >= pageAspect ? FitMode.Height : FitMode.Width;
    }
    return configuredFitMode;
  };

  const storeFitZoom = (): void => {
    if (state.layout === LayoutTypes.Fixed && getEffectiveFitMode() && zoom.target > 0) {
      if (state.config.fixedLimitZoomOut) {
        updateState({ fitZoom: zoom.target, minimumZoomValue: zoom.target });
      } else {
        updateState({ fitZoom: zoom.target });
      }
    }
  };

  const onReadModeChangeEvent = (instant = false): void => {
    const fitMode = getEffectiveFitMode();
    const newMargins = state.readMode
      ? { ...state.config.readModeMargin }
      : { ...state.config.uiModeMargin };
    if (!state.readMode && state.layout === LayoutTypes.Flow) {
      newMargins.bottom += state.fontSize * 3;
    }

    const currentWidth = state.containerWidth;
    const horizontalMargin = newMargins.left + newMargins.right;
    const targetWidth = currentWidth - horizontalMargin;
    const widthNeededScale = targetWidth / currentWidth;

    const currentHeight = state.containerHeight;
    const verticalMargin =
      state.layout === LayoutTypes.Fixed && fitMode === FitMode.Height
        ? state.config.readModeMargin.top + state.config.readModeMargin.bottom
        : newMargins.top + newMargins.bottom;
    const targetHeight = currentHeight - verticalMargin;
    const heightNeededScale = targetHeight / currentHeight;

    scale.target = Math.max(Math.min(widthNeededScale, heightNeededScale), 0);
    if (state.layout === LayoutTypes.Fixed) {
      if (fitMode === FitMode.Height) {
        scale.target = Math.max(heightNeededScale, 0);
      }
      if (fitMode === FitMode.Width) {
        scale.target = Math.max(widthNeededScale, 0);
      }
    }

    if (state.scrollMode === 'horizontal') {
      left.target = newMargins.left;
    } else {
      const widthReduction = currentWidth * (1 - scale.target);
      const marginWidth = widthReduction - newMargins.left - newMargins.right;
      left.target = newMargins.left + marginWidth / 2;
    }

    if (state.scrollMode === 'vertical') {
      top.target = newMargins.top;
    } else {
      const heightReduction = currentHeight * (1 - scale.target);
      const marginHeight = heightReduction - newMargins.top - newMargins.bottom;
      top.target = newMargins.top + marginHeight / 2;
    }

    updateState({
      margin: newMargins,
    });
    if (instant) {
      left.current = left.target;
      top.current = top.target;
      scale.current = scale.target;
      scale.speed = 0;
      top.speed = 0;
      left.speed = 0;
      applyCSSProps();
    } else {
      executeTransitions();
    }
    setCSSProperty('scroller-left', `${state.margin.left}px`);
    setCSSProperty('scroller-scale', `${scale.target}`);
  };

  const resetPageProps = (): void => {
    if (!state.avoidReset) {
      const targetSlugScrollPosition = getScrollFromContentSlug(state) ?? 0;
      scroll.target = targetSlugScrollPosition;
      scroll.current = scroll.target;
      scroll.speed = 0;
      recalculateCurrentPage(state, scroll.current, true);
    }
  };

  const onScrollModeChange = (): void => {
    setTimeout(() => {
      onReadModeChangeEvent(true);
      scroll.current = getScrollFromContentSlug(state) ?? 0;
      scroll.target = scroll.current;
      scroll.speed = 0;
      if (state.layout === LayoutTypes.Fixed) {
        reCalcScrollLimits(state, true);
      }
      applyCSSProps();
    }, 0);
  };

  const onContentSlugChanged = (slug: string): void => {
    const targetSlugScrollPosition = getScrollFromContentSlug(state, slug);
    if (targetSlugScrollPosition !== null && state.forceScroll === undefined) {
      const scrollLimits = getMinAndMaxScroll(state);
      if (targetSlugScrollPosition > scrollLimits.maxScroll) {
        scroll.target = scrollLimits.maxScroll;
        scroll.forceUpdate = true;
      } else if (targetSlugScrollPosition < scrollLimits.minScroll) {
        scroll.target = scrollLimits.minScroll;
        scroll.forceUpdate = true;
      } else {
        scroll.target = targetSlugScrollPosition;
      }
    }
    executeTransitions();
    scroll.forceUpdate = false;
  };

  const resetPageScroll = (): void => {
    const scrollingElement = document.scrollingElement ?? document.body;
    scrollingElement.scrollTop = 0;
  };

  const fitHeight = (): void => {
    if (state.layout === LayoutTypes.Fixed) {
      scale.target = Math.max(
        0,
        (state.containerHeight - state.margin.top - state.margin.bottom) / state.containerHeight,
      );
      top.target = state.margin.top;
      zoom.target = state.containerHeight / refHeight();
      if (state.scrollMode === 'horizontal') {
        left.target = state.margin.left;
      } else {
        const widthReduction = state.containerWidth * (1 - scale.target);
        const marginWidth = widthReduction - state.margin.left - state.margin.right;
        left.target = state.margin.left + marginWidth / 2;
      }
    }
  };

  const fitWidth = (): void => {
    if (state.layout === LayoutTypes.Fixed) {
      scale.target = Math.max(
        0,
        (state.containerWidth - state.margin.left - state.margin.right) / state.containerWidth,
      );
      left.target = state.margin.left;
      zoom.target = state.containerWidth / refWidth();
      if (state.scrollMode === 'vertical') {
        top.target = state.margin.top;
      } else {
        const heightReduction = state.containerHeight * (1 - scale.target);
        const marginHeight = heightReduction - state.margin.top - state.margin.bottom;
        top.target = state.margin.top + marginHeight / 2;
      }
    }
  };

  const onChapterChange = (): void => {
    resetPageScroll();
    if (state.layout === LayoutTypes.Fixed) {
      const fitMode = getEffectiveFitMode();
      if (fitMode === FitMode.Height) {
        fitHeight();
      } else if (fitMode === FitMode.Width) {
        fitWidth();
      } else if (fitMode === FitMode.Page) {
        const fitWidthZoom = Math.max(
          0,
          (state.containerWidth - state.margin.left - state.margin.right) / state.containerWidth,
        );
        const fitHeightZoom = Math.max(
          0,
          (state.containerHeight - state.margin.top - state.margin.bottom) / state.containerHeight,
        );
        if (fitWidthZoom < fitHeightZoom) {
          fitWidth();
        } else {
          fitHeight();
        }
        navigateToContentSlug(state.contentSlug);
      } else {
        zoom.target = state.zoom;
      }
      scale.current = scale.target;
      zoom.current = zoom.target;
      top.current = top.target;
      left.current = left.target;
      storeFitZoom();
    }
    resetPageProps();
    if (state.layout === LayoutTypes.Fixed) {
      reCalcScrollLimits(state, true);
    }
    applyCSSProps();
  };

  const onPositionBySlugChange = (): void => {
    if (state.layout === LayoutTypes.Fixed) {
      const fitMode = getEffectiveFitMode();
      // With auto-fit, base the zoom on the container (consistent with the fit decision) instead of
      // the window, so it works even when the viewer doesn't fill the whole window.
      const referenceHeight = state.config.fixedAutoFit
        ? state.containerHeight
        : window.innerHeight;
      const referenceWidth = state.config.fixedAutoFit ? state.containerWidth : window.innerWidth;
      if (fitMode === FitMode.Height) {
        zoom.target = referenceHeight / refHeight();
      } else if (fitMode === FitMode.Width) {
        zoom.target = referenceWidth / refWidth();
      } else {
        zoom.target = state.zoom;
      }
      zoom.current = zoom.target;
      storeFitZoom();
      reCalcScrollLimits(state, true);
    }
    resetPageProps();
    applyCSSProps();
  };

  const onZoomChange = (): void => {
    if (!zoomUpdatedByApplyCSSProps && state.layout === LayoutTypes.Fixed) {
      zoom.target = state.zoom;
      zoom.current = zoom.target;
      zoom.forceUpdate = true;
      reCalcScrollLimits(state, true);
      executeTransitions();
      zoom.forceUpdate = false;
    }
  };

  const onForceScrollChange = (newScroll: number | undefined): void => {
    if (newScroll !== undefined) {
      scroll.target = newScroll * -1;
      scroll.current = scroll.target;
      scroll.speed = 0;
      scroll.forceUpdate = true;
      updateState({
        forceScroll: undefined,
      });
      executeTransitions();
      scroll.forceUpdate = false;
    }
  };

  const onAnimateToScroll = (newScroll: number | undefined): void => {
    if (newScroll !== undefined) {
      scroll.target = newScroll * -1;
      updateState({
        animateToScroll: undefined,
      });
      executeTransitions();
    }
  };

  addOnChangeEventListener('forceScroll', onForceScrollChange);
  addOnChangeEventListener('animateToScroll', onAnimateToScroll);
  addOnChangeEventListener('zoom', onZoomChange);
  addOnChangeEventListener('chapterNumber', onChapterChange);
  addOnChangeEventListener('wrapperReady', onChapterChange);
  addOnChangeEventListener('fitMode', onChapterChange);
  addOnChangeEventListener('positionBySlug', onPositionBySlugChange);
  addOnChangeEventListener('contentSlug', onContentSlugChanged);
  addOnChangeEventListener('scrollMode', onScrollModeChange);
  addOnChangeEventListener('readMode', () => onReadModeChangeEvent());
  addOnChangeEventListener('containerWidth', () => onReadModeChangeEvent());
  addOnChangeEventListener('containerHeight', () => onReadModeChangeEvent());
  addOnChangeEventListener('fontSize', () => onReadModeChangeEvent());

  onReadModeChangeEvent(true);
  scrollController(state, dispatch, executeTransitions);
  updateState({
    animate: true,
    animating: false,
  });

  unmountAnimationsHandler = (): void => {
    resetLastPage();
    resetInterpolationValues();
    applyCSSProps();
  };
};

export const unmountAnimations = (): void => {
  unmountAnimationsHandler();
};

export default animationController;
