/* eslint-disable no-bitwise */
/* eslint-disable no-param-reassign */

import { SetReadMode } from '../../model/actions/global';
import { DispatchAPIAction } from '../../model/actions/common';
import { SelectionInfo, SyntheticEvent } from '../../model/dom';
import { FixedState, GlobalState, PaginatedState, ScrolledState, State } from '../../model/state';
import { OnHighlightClick, OnLinkClick, OnUserSelect } from '../../model/events';
import { Coordinates } from '../../model/highlights';

import { drawHighlights } from '../../utils/highlights';
import setCSSProperty from '../../utils/setCSSProperty';
import { updateState } from '../state';
import getCoordinatesFromEvent from './getCoordinatesFromEvent';
import getMinAndMaxScroll, { getMinAndMaxAltScroll } from './getMinAndMaxScroll';
import getSyntheticEvent from './getSyntheticEvent';
import { zoom, scale, altScroll, scroll } from './interpolationValues';
import getWordSelection from './getWordSelection';
import scrollInertiaAndLimits from './scrollInertiaAndLimits';
import getScrollFromContentSlug from './getScrollFromContentSlug';
import { LayoutTypes } from '../../model/viewerSettings';
import updateZoom from './updateZoom';
import getClickedHighlight from './getClickedHighlight';
import removeSelectionMenu from '../../utils/highlights/removeSelectionMenu';
import removeNotesDialog from '../../utils/highlights/removeNotesDialog';
import drawExtensors, { removeExtensors } from '../../utils/highlights/drawExtensors';
import extendSelection from '../../utils/highlights/extendSelection';
import clearNativeSelection from '../../utils/highlights/clearNativeSelection';
import clearSelection from '../../utils/highlights/clearSelection';
import getFixedContentContainer from '../../utils/highlights/getFixedContentContainer';
import getClickedLink from '../../utils/highlights/getClickedLink';
import { addOnChangeEventListener } from '../state/stateChangeEvents';
import getTouches from '../../utils/getTouches';
import calculateDistance from '../../utils/calculateDistance';
import getTouchCenter from '../../utils/getTouchCenter';
import recalculateCurrentPage from './recalculateCurrentPage';
import navigateToPreviousChapter from '../actions/navigateToPreviousChapter';
import navigateToNextChapter from '../actions/navigateToNextChapter';
import getSelectionRangeFromSelection from '../../utils/getSelectionRangeFromSelection';

/**
 * Sizes the native scroller content to the real scroll range so the scrollbar thumb can travel all
 * the way to the last page. The viewer drives the scroller in unscaled content coordinates
 * (scrollLeft = -scroll.current), so the needed scrollable distance is -minScroll; adding the
 * scroller's own viewport gives the content size (scrollWidth - clientWidth === -minScroll).
 * It depends on the scroller viewport, so it must run again whenever the scroller is resized (e.g.
 * when the side panel opens and the scrollbar is shifted to its right).
 */
export const syncScrollerContentSize = (
  state: (GlobalState & FixedState & ScrolledState) | (GlobalState & FixedState & PaginatedState),
  scrollLimits = getMinAndMaxScroll(state),
): void => {
  if (state.scrollerContentNode && state.scrollerNode) {
    if (state.scrollMode === 'horizontal') {
      const viewport = state.scrollerNode.clientWidth;
      state.scrollerContentNode.style.width = `${Math.max(
        -scrollLimits.minScroll + viewport,
        viewport,
      )}px`;
    } else if (state.scrollMode === 'vertical') {
      const viewport = state.scrollerNode.clientHeight;
      state.scrollerContentNode.style.height = `${Math.max(
        -scrollLimits.minScroll + viewport,
        viewport,
      )}px`;
    }
  }
};

export const reCalcScrollLimits = (
  state: (GlobalState & FixedState & ScrolledState) | (GlobalState & FixedState & PaginatedState),
  instant = false,
): void => {
  const scrollLimits = getMinAndMaxScroll(state);
  syncScrollerContentSize(state, scrollLimits);
  if (scroll.target > scrollLimits.maxScroll) {
    scroll.target = scrollLimits.maxScroll;
    scroll.speed = 0;
  } else if (scroll.target < scrollLimits.minScroll) {
    scroll.target = scrollLimits.minScroll;
    scroll.speed = 0;
  }
  const altScrollLimits = getMinAndMaxAltScroll(state);
  if (altScroll.target > altScrollLimits.maxScroll) {
    altScroll.target = altScrollLimits.maxScroll;
    altScroll.speed = 0;
  } else if (altScroll.target < altScrollLimits.minScroll) {
    altScroll.target = altScrollLimits.minScroll;
    altScroll.speed = 0;
  }
  if (instant) {
    scroll.current = scroll.target;
    altScroll.current = altScroll.target;
  }
};

const scrollController = (
  state: State,
  dispatch: DispatchAPIAction,
  executeTransitions: (instant?: boolean) => void,
): void => {
  const { selectionHighlightsNode } = state as Required<State>;

  let mouseDown = false;
  let lastDelta = 0;
  let altDelta = 0;
  let fingers = 0;
  let lastX: null | number = null;
  let lastY: null | number = null;
  let lastMoveMilliseconds: number = new Date().getTime();
  let lastTouchStart = 0;
  let lastZoomCenter: Coordinates | null = null;
  let startTouches = new Array<Coordinates>();
  let nthZoom = 0;
  let lastZoom = 1;
  let zoomFactor = 1;
  let initialSelection: SelectionInfo | null = null;
  let currentSelection: Range | null = null;
  let isFirstMove = true;
  let isDoubleTap = false;
  let updatePlanned = false;
  let isSelecting = false;
  let mobileSelection = false;
  let clickedLink: HTMLAnchorElement | null = null;
  let clickSecurityTimeout: NodeJS.Timeout | null = null;
  let isClick = false;
  let syntheticEvent: SyntheticEvent;
  let mobileSelectionTimeout: NodeJS.Timeout | null = null;

  const detectDoubleTap = (): void => {
    const time = new Date().getTime();
    if (fingers > 1) {
      lastTouchStart = 0;
    }
    isDoubleTap = time - lastTouchStart < state.config.doubleTapThreshold;
    if (fingers === 1) {
      lastTouchStart = time;
    }
  };

  const handleZoom = (ev: TouchEvent, newZoom: number): void => {
    if (state.layout === LayoutTypes.Fixed) {
      const touchCenter = getTouchCenter(getTouches(ev));
      nthZoom += 1;
      if (nthZoom > 3) {
        let theZoom = newZoom / lastZoom;
        lastZoom = newZoom;
        const originalZoomFactor = zoomFactor;
        zoomFactor *= theZoom;
        theZoom = zoomFactor / originalZoomFactor;
        const previousZoomTarget = zoom.target;
        zoom.target *= theZoom;
        // Clamp to the effective zoom bounds (minimumZoomValue honors the zoom-out limit, if set),
        // consistent with the wheel handler in updateZoom.
        zoom.target = Math.min(
          state.maximumZoomValue,
          Math.max(zoom.target, state.minimumZoomValue),
        );
        // Only correct the focal point and follow the fingers when the zoom actually changed.
        // When clamped at the limit, this prevents the content from drifting on further pinching.
        const zoomChanged = zoom.target !== previousZoomTarget;
        if (!zoomChanged) {
          // Keep the accumulator in sync with the clamped zoom so pinching back in responds
          // immediately (no dead zone after hitting the limit).
          zoomFactor = originalZoomFactor;
        }
        if (zoomChanged) {
          if (state.scrollMode === 'vertical') {
            scroll.target -= (theZoom - 1) * (touchCenter.y / zoom.target);
            altScroll.target -= (theZoom - 1) * (touchCenter.x / zoom.target);
          }
          if (state.scrollMode === 'horizontal') {
            scroll.target -= (theZoom - 1) * (touchCenter.x / zoom.target);
            altScroll.target -= (theZoom - 1) * (touchCenter.y / zoom.target);
          }
          reCalcScrollLimits(state, true);
        }
        if (zoomChanged && lastZoomCenter) {
          if (state.scrollMode === 'vertical') {
            scroll.target += touchCenter.y - lastZoomCenter.y;
            altScroll.target += touchCenter.x - lastZoomCenter.x;
          }
          if (state.scrollMode === 'horizontal') {
            scroll.target += touchCenter.x - lastZoomCenter.x;
            altScroll.target += touchCenter.y - lastZoomCenter.y;
          }
        }
        if (updatePlanned) {
          return;
        }
        updatePlanned = true;
        setTimeout(() => {
          updatePlanned = false;
          updateState({ animate: false });
          executeTransitions();
          updateState({ animate: true, fitMode: undefined });
          recalculateCurrentPage(state, scroll.current, true);
        }, 0);
      }
      lastZoomCenter = touchCenter;
    }
  };

  const onDragStart = (ev: MouseEvent | TouchEvent): void => {
    if (ev.type === 'touchstart') {
      isFirstMove = true;
      fingers = (ev as TouchEvent).touches.length;
      detectDoubleTap();
    } else {
      isFirstMove = false;
    }

    clickedLink = null;
    clearSelection();
    removeExtensors(state);
    removeSelectionMenu(state);
    removeNotesDialog(state);

    if ((ev.type === 'touchstart' && fingers === 1) || (ev as MouseEvent).button === 0) {
      setCSSProperty('user-select', 'none');
      initialSelection = null;
      currentSelection = null;
      isSelecting = false;
      syntheticEvent = getSyntheticEvent(ev);
      if (clickSecurityTimeout) {
        clearTimeout(clickSecurityTimeout);
        clickSecurityTimeout = null;
      }
      isClick = true;
      const clickedHighlight =
        !state.config.disableSelection &&
        state.config.eventHandler &&
        getClickedHighlight(ev, syntheticEvent);
      if (clickedHighlight) {
        const userHighlightInfo = state.currentUserHighlights.get(clickedHighlight)!;
        if (userHighlightInfo) {
          const { start, end, obfuscatedText } = userHighlightInfo;
          const onHighlightClick: OnHighlightClick = {
            type: 'onHighlightClick',
            slug: state.slug,
            productSlug: state.productSlug,
            key: clickedHighlight,
            ranges: [{ start, end, obfuscatedText }],
          };
          const handler = state.config.eventHandler!;
          handler(onHighlightClick).catch((ex) => {
            const { stack, message } = ex as Error;
            console.error('Error at handler', stack || message);
          });
          updateState({
            lastClickCoords: { x: syntheticEvent.clientX, y: syntheticEvent.clientY },
            highlightClicked: true,
          });
          return;
        }
      }
      setCSSProperty('user-select', 'text');
      const wordSelection =
        !state.config.disableSelection && getWordSelection(state, ev, syntheticEvent);
      setCSSProperty('user-select', 'none');
      if (wordSelection) {
        clickedLink = getClickedLink(syntheticEvent, state);
        ev.stopPropagation();
        initialSelection = {
          startContainer: wordSelection.startContainer,
          startOffset: wordSelection.startOffset,
          endContainer: wordSelection.endContainer,
          endOffset: wordSelection.endOffset,
        };
        if (ev.type === 'touchstart') {
          mobileSelectionTimeout = setTimeout(() => {
            mobileSelection = true;
            mobileSelectionTimeout = null;
            currentSelection = wordSelection;
            updateState({
              selectingText: true,
            });
          }, 400);
        } else if (!clickedLink) {
          ev.preventDefault();
          isSelecting = true;
          return;
        }
      }
      mouseDown = true;
      lastX = null;
      lastY = null;
      lastDelta = 0;
      altDelta = 0;
    }
  };

  const updateScrollDeltas = (ev: MouseEvent | TouchEvent): void => {
    const screenToScale =
      1 /
      (state.layout === LayoutTypes.Flow
        ? Math.abs(scale.current)
        : Math.abs(scale.current * zoom.current));
    const coordinates = getCoordinatesFromEvent(ev);
    if (state.layout === LayoutTypes.Flow) {
      if (state.scrollMode === 'horizontal') {
        if (lastX !== null) {
          lastDelta = coordinates.x - lastX;
          lastDelta *= screenToScale;
        }
        lastX = coordinates.x;
      }
      if (state.scrollMode === 'vertical') {
        if (lastY !== null) {
          lastDelta = coordinates.y - lastY;
          lastDelta *= screenToScale;
        }
        lastY = coordinates.y;
      }
    }
    if (state.layout === LayoutTypes.Fixed) {
      if (state.scrollMode === 'horizontal') {
        if (lastX !== null) {
          lastDelta = coordinates.x - lastX;
          lastDelta *= screenToScale;
        }
        lastX = coordinates.x;
        if (lastY !== null) {
          altDelta = coordinates.y - lastY;
          altDelta *= screenToScale;
        }
        lastY = coordinates.y;
      }
      if (state.scrollMode === 'vertical') {
        if (lastX !== null) {
          altDelta = coordinates.x - lastX;
          altDelta *= screenToScale;
        }
        lastX = coordinates.x;
        if (lastY !== null) {
          lastDelta = coordinates.y - lastY;
          lastDelta *= screenToScale;
        }
        lastY = coordinates.y;
      }
    }
  };

  const onDragEnd = (ev: MouseEvent | TouchEvent): void => {
    // Pinch/zoom gesture end: if the zoom settled at the fit level, recenter the current page on
    // both axes (a zoom-out to the limit can otherwise leave the page off-center until you scroll).
    if (state.layout === LayoutTypes.Fixed && fingers === 2) {
      const atFitZoom = !state.fitZoom || state.zoom <= state.fitZoom * 1.02;
      if (atFitZoom) {
        const alignedScroll = getScrollFromContentSlug(state);
        if (alignedScroll !== null) {
          scroll.target = alignedScroll;
        }
        altScroll.target = 0;
        scrollInertiaAndLimits(state, scroll, 0, executeTransitions, dispatch, true, false);
        scrollInertiaAndLimits(state, altScroll, 0, executeTransitions, dispatch, true, true);
      }
      fingers = 0;
    }

    if (mobileSelectionTimeout) {
      clearTimeout(mobileSelectionTimeout);
      mobileSelectionTimeout = null;
    }

    if (!currentSelection) {
      // A tap (no text selection gesture) must not leave the native selection used to detect the
      // word under the finger: WebKit paints it (even the whole viewer) once user-select is back
      clearNativeSelection();
    }

    if (mouseDown) {
      mouseDown = false;
      let inertialDelta = lastDelta;
      let altInertialDelta = altDelta;
      updateScrollDeltas(ev);
      const timeFromLastMove = new Date().getTime() - lastMoveMilliseconds;

      if (lastDelta || timeFromLastMove > 100) {
        if (Math.sign(lastDelta) === Math.sign(inertialDelta)) {
          inertialDelta = lastDelta;
        } else if (timeFromLastMove > 100) {
          inertialDelta = 0;
        }
      }
      scroll.target = scroll.current + inertialDelta * state.animationInertia;
      scrollInertiaAndLimits(state, scroll, inertialDelta, executeTransitions, dispatch);
      if (state.layout === LayoutTypes.Fixed) {
        if (altDelta || timeFromLastMove > 100) {
          if (Math.sign(altDelta) === Math.sign(altInertialDelta)) {
            altInertialDelta = altDelta;
          } else if (timeFromLastMove > 100) {
            altInertialDelta = 0;
          }
        }
        altScroll.target = altScroll.current + altDelta * state.animationInertia;
        scrollInertiaAndLimits(
          state,
          altScroll,
          altInertialDelta,
          executeTransitions,
          dispatch,
          false,
          true,
        );
      }

      if (isClick && state.config.eventHandler) {
        isClick = false;
        clickedLink = clickedLink || getClickedLink(syntheticEvent, state);
        if (clickedLink) {
          ev.preventDefault();
          const event: OnLinkClick = {
            type: 'onLinkClick',
            slug: state.slug,
            productSlug: state.productSlug,
            url: clickedLink.getAttribute('href'),
            querySelector: `[data-link="${clickedLink.dataset.link || ''}"]`,
          };
          state.config.eventHandler(event).catch((ex) => {
            const { stack, message } = ex as Error;
            console.error('Error at event handler', stack || message);
          });
        }
      }

      setTimeout(() => {
        updateState({
          dragging: false,
        });
        if (!state.animating) {
          setCSSProperty('pointer-events', 'auto');
          setCSSProperty('user-select', 'auto');
        }
      }, 0);
    }

    if (initialSelection && currentSelection) {
      ev.preventDefault();
      updateState({
        currentSelection,
      });
      if (mobileSelection) {
        const highlights = drawHighlights(selectionHighlightsNode, [currentSelection]);
        mobileSelection = false;
        drawExtensors(highlights, currentSelection, state);
      } else {
        syntheticEvent = getSyntheticEvent(ev);
        updateState({
          lastClickCoords: { x: syntheticEvent.clientX, y: syntheticEvent.clientY },
        });
        drawHighlights(selectionHighlightsNode, [currentSelection]);
      }
      setCSSProperty('user-select', 'none');
      clearNativeSelection();
      setTimeout((): void => {
        updateState({
          selectingText: false,
        });
      }, 0);
      if (
        !currentSelection.collapsed &&
        currentSelection.toString().trim() &&
        state.config.eventHandler
      ) {
        const event: OnUserSelect = {
          type: 'onUserSelect',
          slug: state.slug,
          productSlug: state.productSlug,
          range: getSelectionRangeFromSelection(currentSelection),
        };
        state.config.eventHandler(event).catch((ex) => {
          const { stack, message } = ex as Error;
          console.error('Error at event handler', stack || message);
        });
      }
    }
    if (state.highlightClicked) {
      setTimeout(() => {
        updateState({ highlightClicked: false });
      }, 0);
    }
    initialSelection = null;
    currentSelection = null;
    mobileSelection = false;
    isSelecting = false;
  };

  const onDragMove = (ev: MouseEvent | TouchEvent): void => {
    if (ev.type === 'touchmove' && fingers === 2 && !isDoubleTap) {
      mouseDown = false;
      mobileSelection = false;
      isSelecting = false;
      initialSelection = null;
      currentSelection = null;
      const touchEvent = ev as TouchEvent;
      ev.stopPropagation();
      ev.preventDefault();
      if (isFirstMove) {
        lastZoom = 1;
        nthZoom = 0;
        lastZoomCenter = null;
        startTouches = getTouches(touchEvent);
      } else if (startTouches.length === 2 && touchEvent.touches.length === 2) {
        handleZoom(touchEvent, calculateDistance(startTouches, getTouches(touchEvent)));
      } else {
        console.warn('Not first move and not same touches');
      }
      isFirstMove = false;
      return;
    }

    if (isClick) {
      if (clickSecurityTimeout) {
        isClick = false;
        clickedLink = null;
        clearTimeout(clickSecurityTimeout);
        clickSecurityTimeout = null;
      } else {
        clickSecurityTimeout = setTimeout(() => {
          clickSecurityTimeout = null;
          isClick = false;
          clickedLink = null;
        }, state.config.clickTimeout);
      }
    }
    if (mobileSelectionTimeout) {
      updateState({
        selectingText: false,
      });
      clearTimeout(mobileSelectionTimeout);
      mobileSelectionTimeout = null;
      mobileSelection = false;
    }

    if (mouseDown) {
      ev.stopPropagation();
      if (!state.dragging) {
        updateState({
          dragging: true,
        });
        setCSSProperty('pointer-events', 'none');
        setCSSProperty('user-select', 'none');
      }
      scroll.forceUpdate = true;
      updateScrollDeltas(ev);
      scroll.current += lastDelta;
      scroll.target = scroll.current;
      if (state.layout === LayoutTypes.Fixed) {
        if (state.scrollMode === 'vertical') {
          const fitWidthZoom = window.innerWidth / state.maxWidth;
          if (fitWidthZoom < zoom.current) {
            altScroll.current += altDelta;
            altScroll.target = altScroll.current;
          }
        } else if (state.scrollMode === 'horizontal') {
          const fitHeightZoom = window.innerHeight / state.maxHeight;
          if (fitHeightZoom < zoom.current) {
            altScroll.current += altDelta;
            altScroll.target = altScroll.current;
          }
        }
      }
      executeTransitions();
      scroll.forceUpdate = false;
      lastMoveMilliseconds = new Date().getTime();
    }
    if (isSelecting && initialSelection) {
      setCSSProperty('user-select', 'text');
      if (!state.selectingText) {
        updateState({
          selectingText: true,
        });
      }
      const event = getSyntheticEvent(ev);
      const wordSelection = getWordSelection(state, ev, event);
      if (wordSelection) {
        const container =
          state.layout === LayoutTypes.Fixed &&
          getFixedContentContainer(wordSelection.startContainer);
        if (!container || container.contains(initialSelection.startContainer)) {
          const { range } = extendSelection(wordSelection, initialSelection);
          currentSelection = range;
          drawHighlights(selectionHighlightsNode, [currentSelection]);
        }
      }
    }
  };

  let onWheelStopTimeout: NodeJS.Timeout | null = null;
  // Scroll position (aligned) at the start of the current wheel gesture, to snap by whole pages.
  let wheelStartScroll: number | null = null;

  const onWheelStop = (): void => {
    onWheelStopTimeout = null;
    // Wheel snap: page nearest to where the free scroll ended, but at least one page from the start
    // page in the scroll direction (symmetric both ways, never bounces back).
    const fixed = state as FixedState;
    const atFit = !fixed.fitZoom || fixed.zoom <= fixed.fitZoom * 1.02;
    if (
      wheelStartScroll !== null &&
      lastDelta !== 0 &&
      state.config.fixedSmartScroll &&
      atFit &&
      fixed.contentsInfo?.length
    ) {
      const positions = fixed.contentsInfo
        .map((c) => (state.scrollMode === 'vertical' ? c.top : c.left))
        .sort((a, b) => a - b);
      const pageIndex = (pos: number): number =>
        positions.reduce(
          (best, p, i) => (Math.abs(p - pos) < Math.abs(positions[best] - pos) ? i : best),
          0,
        );
      const start = pageIndex(wheelStartScroll * -1);
      const index =
        lastDelta < 0
          ? Math.max(pageIndex(scroll.target * -1), start + 1)
          : Math.min(pageIndex(scroll.target * -1), start - 1);
      scroll.target = positions[Math.min(Math.max(index, 0), positions.length - 1)] * -1;
    }
    wheelStartScroll = null;
    scrollInertiaAndLimits(state, scroll, lastDelta, executeTransitions, dispatch, true);
  };

  const onWheel = (ev: WheelEvent): void => {
    if (ev.ctrlKey) {
      if (state.layout === 'flow') {
        if (ev.deltaY < 0 && !state.readMode) {
          const action: SetReadMode = {
            type: 'setReadMode',
            readModeActive: true,
          };
          dispatch(action).catch((ex) => {
            const { stack, message } = ex as Error;
            console.error('Error dispatching action', stack || message);
          });
        }
        if (ev.deltaY > 0 && state.readMode) {
          const action: SetReadMode = {
            type: 'setReadMode',
            readModeActive: false,
          };
          dispatch(action).catch((ex) => {
            const { stack, message } = ex as Error;
            console.error('Error dispatching action', stack || message);
          });
        }
      } else {
        updateState({ fitMode: undefined });
        updateZoom(zoom.target - ev.deltaY * state.zoomSpeed, state);
        reCalcScrollLimits(state);
        executeTransitions();
      }
      ev.preventDefault();
    } else if (!mouseDown) {
      // First event of a wheel gesture: remember the aligned start position for the page snap.
      if (!onWheelStopTimeout) {
        wheelStartScroll = scroll.target;
      }
      if (!state.dragging) {
        updateState({
          dragging: true,
        });
      }
      scroll.forceUpdate = true;
      if (state.layout === LayoutTypes.Fixed) {
        if (state.scrollMode === 'vertical') {
          lastDelta = ev.deltaY * -1;
          altDelta = ev.deltaX * -1;
        } else {
          lastDelta = ev.deltaX * -1;
          altDelta = ev.deltaY * -1;
        }
        altScroll.current += altDelta;
        const altScrollLimits = getMinAndMaxAltScroll(state);
        if (altScroll.current > altScrollLimits.maxScroll) {
          altScroll.current = altScrollLimits.maxScroll;
          altScroll.speed = 0;
          altDelta = 0;
        } else if (altScroll.current < altScrollLimits.minScroll) {
          altScroll.current = altScrollLimits.minScroll;
          altScroll.speed = 0;
          altDelta = 0;
        }
        altScroll.target = altScroll.current;
      } else if (ev.deltaX !== 0) {
        lastDelta = ev.deltaX * -1;
      } else {
        lastDelta = ev.deltaY * -1;
      }
      scroll.current += lastDelta;
      const scrollLimits = getMinAndMaxScroll(state);
      if (scroll.current > scrollLimits.maxScroll) {
        scroll.current = scrollLimits.maxScroll;
        scroll.speed = 0;
        lastDelta = 0;
      } else if (scroll.current < scrollLimits.minScroll) {
        scroll.current = scrollLimits.minScroll;
        scroll.speed = 0;
        lastDelta = 0;
      }
      scroll.target = scroll.current;
      executeTransitions();
      scroll.forceUpdate = false;
      if (onWheelStopTimeout) {
        clearTimeout(onWheelStopTimeout);
      }
      onWheelStopTimeout = setTimeout(onWheelStop, 50);
      ev.preventDefault();
    }
  };

  const onScroll = (ev: Event): void => {
    const scrollerPosition =
      state.scrollMode === 'vertical'
        ? state.scrollerNode!.scrollTop
        : state.scrollerNode!.scrollLeft;
    // Ignore scroll events caused by our own programmatic sync (from applyCSSProps). Only genuine
    // user scrolls (dragging the scrollbar) move the scroller away from the value we last set
    if (Math.abs(scrollerPosition - state.scrollerSync) < 2) {
      return;
    }
    if (state.scrollMode === 'horizontal') {
      lastDelta = (-1 * state.scrollerNode!.scrollLeft - scroll.current) * 0.1;
    } else {
      lastDelta = (-1 * state.scrollerNode!.scrollTop - scroll.current) * 0.1;
    }
    if (!state.updatingScroller) {
      ev.preventDefault();
      if (state.scrollMode === 'horizontal') {
        scroll.target = -1 * state.scrollerNode!.scrollLeft;
        scroll.current = scroll.target;
      } else if (state.scrollMode === 'vertical') {
        scroll.target = -1 * state.scrollerNode!.scrollTop;
        scroll.current = scroll.target;
      }
      // Move the content to the scrollbar position immediately (instant). Without this, when the
      // thumb position already equals the current scroll and nothing is animating,
      // executeTransitions is a no-op, so the thumb moves but the page does not — the "stuck/jittery"
      // dragging. We also load the pages around the new position with avoidUpdate=true, so this does
      // NOT change contentSlug (which would snap scroll back to a page boundary and fight the drag).
      executeTransitions(true);
      recalculateCurrentPage(state, scroll.current, true);
    }
  };

  const avoidDrag = (ev: Event): void => {
    ev.preventDefault();
    ev.stopPropagation();
  };

  const onNextChapter = (ev: Event): void => {
    ev.preventDefault();
    ev.stopPropagation();
    navigateToNextChapter({
      action: {
        type: 'navigateToNextChapter',
      },
      state,
    }).catch(console.error);
  };

  const onPrevChapter = (ev: Event): void => {
    ev.preventDefault();
    ev.stopPropagation();
    navigateToPreviousChapter({
      action: {
        type: 'navigateToPreviousChapter',
        goToEnd: true,
      },
      state,
    }).catch(console.error);
  };

  state.readGardenContainerNode?.addEventListener('dragstart', avoidDrag);
  state.readGardenContainerNode?.addEventListener('dragend', avoidDrag);

  state.readGardenContainerNode?.addEventListener('mousedown', onDragStart);
  state.readGardenContainerNode?.addEventListener('touchstart', onDragStart);
  if (state.scrollerNode) {
    state.scrollerNode.addEventListener('scroll', onScroll);
    if (typeof ResizeObserver !== 'undefined') {
      // The scroller viewport changes when the side panel opens/closes (its left follows the viewer
      // margin), so the content size must be recalculated or the thumb/page mapping drifts
      const { scrollerNode } = state;
      const scrollerResizeObserver = new ResizeObserver(() => {
        if (state.unmounted || !scrollerNode.isConnected) {
          scrollerResizeObserver.disconnect();
          return;
        }
        // Only the content size changes: scrollLeft/scrollTop keep mapping to -scroll.current
        if (state.layout === LayoutTypes.Fixed && state.wrapperReady) {
          syncScrollerContentSize(
            state as GlobalState & FixedState & (ScrolledState | PaginatedState),
          );
        }
      });
      scrollerResizeObserver.observe(scrollerNode);
    }
  }
  if (state.nextChapterButton) {
    state.nextChapterButton.addEventListener('click', onNextChapter);
  }
  if (state.prevChapterButton) {
    state.prevChapterButton.addEventListener('click', onPrevChapter);
  }
  window.addEventListener('mouseup', onDragEnd);
  window.addEventListener('touchend', onDragEnd);
  window.addEventListener('mousemove', onDragMove);
  window.addEventListener('touchmove', onDragMove);
  state.readGardenContainerNode?.addEventListener('wheel', onWheel);
  addOnChangeEventListener('containerHeight', () => {
    if (state.layout === LayoutTypes.Fixed) {
      if (state.scrollMode === 'vertical') {
        scrollInertiaAndLimits(state, scroll, 0, executeTransitions, dispatch, true, false, true);
      }
      if (state.scrollMode === 'horizontal') {
        scrollInertiaAndLimits(state, altScroll, 0, executeTransitions, dispatch, true, true, true);
      }
    }
  });
  addOnChangeEventListener('containerWidth', () => {
    if (state.layout === LayoutTypes.Fixed) {
      if (state.scrollMode === 'vertical') {
        scrollInertiaAndLimits(state, altScroll, 0, executeTransitions, dispatch, true, true, true);
      }
      if (state.scrollMode === 'horizontal') {
        scrollInertiaAndLimits(state, scroll, 0, executeTransitions, dispatch, true, false, true);
      }
    }
  });
};

export default scrollController;
