import type { HostMessageAction, PanelHost } from '@devtool/frontend/types';
import { DevtoolMessage } from '@devtool/frontend/types';
import { convertPostMessage } from '../../messageUtils';

/** The id chrome gives to the top level frame of a tab */
const TOP_FRAME_ID = 0;

/**
 * Devtools matches `frameURL` against the url of the frame without its fragment, a url with a `#hash` is never found
 * ("Object not found"), which would make every call to the frame fail.
 */
function withoutFragment(url: string) {
  const hashIndex = url.indexOf('#');
  return hashIndex === -1 ? url : url.slice(0, hashIndex);
}

/** The part of the messages relayed by the background that identifies the frame they came from */
interface FrameMessage {
  method: string;
  frameId?: number;
  frameUrl?: string;
}

/**
 * Keeps track of which frames of the inspected tab are running PixiJS, and picks the one the panel inspects.
 *
 * PixiJS is not always in the top frame, it can live in an iframe (e.g. a game embedded in a website). If that iframe
 * is cross-origin the top frame can't reach into it, so the panel has to evaluate its code inside that frame instead.
 *
 * The content script runs in every frame and reports to the background which relays the messages here, tagged with
 * the frame they came from. Selection rules:
 * - the frame being inspected is kept for as long as it is running PixiJS
 * - otherwise the top frame is preferred, then the oldest frame (lowest frame id)
 */
export class FrameTarget implements PanelHost {
  /** frame id -> url, for every frame we know to be running PixiJS */
  private readonly _frames = new Map<number, string>();
  private _current: number | null = null;

  constructor(private readonly _tabId: number) {}

  /**
   * The url of the frame to evaluate code in, undefined for the top frame.
   * Note: chrome can only look a frame up by url, so two frames with the same url are indistinguishable.
   */
  public get frameUrl() {
    if (this._current === null || this._current === TOP_FRAME_ID) return undefined;
    const url = this._frames.get(this._current);
    return url ? withoutFragment(url) : undefined;
  }

  /**
   * Devtools could not find the frame we evaluate in (removed, or navigated to another url).
   * Stop targeting it so the panel doesn't keep failing on every poll, it is picked up again as soon as
   * it (or its replacement) announces that it runs PixiJS.
   */
  public onFrameNotFound() {
    if (this._current === null) return;
    this._frames.delete(this._current);
    this._current = this._pick();
  }

  /** Called once the panel is connected to the background, ask every frame to announce itself */
  public onConnect() {
    this.probe();
  }

  /** Ask every frame of the tab to announce itself again if it runs PixiJS */
  public probe() {
    chrome.runtime.sendMessage({ ...convertPostMessage(DevtoolMessage.probe, {}), tabId: this._tabId });
  }

  /** Inspect a message relayed by the background and decide what the app should do with it */
  public onMessage(message: FrameMessage): HostMessageAction {
    // the page navigated, all the frames are new
    if (message.method === DevtoolMessage.pageReload) {
      this._frames.clear();
      this._current = null;
      this.probe();
      return 'pass';
    }

    const { frameId, frameUrl } = message;
    // not from a frame (e.g. panel shown/hidden)
    if (frameId === undefined) return 'pass';

    if (message.method === DevtoolMessage.inactive) {
      return this._onInactive(frameId);
    }

    // anything else means PixiJS is running in that frame
    if (frameUrl !== undefined) {
      this._frames.set(frameId, frameUrl);
    } else if (!this._frames.has(frameId)) {
      this._frames.set(frameId, '');
    }

    if (this._current === null) {
      this._current = this._pick();
      return 'retarget';
    }

    if (this._current !== frameId) {
      // frames we are not inspecting can still be hooked up from before, their stats are not ours to show
      const isStateUpdate =
        message.method === DevtoolMessage.stateUpdate || message.method === DevtoolMessage.overlayStateUpdate;
      return isStateUpdate ? 'ignore' : 'pass';
    }

    return 'pass';
  }

  private _onInactive(frameId: number): HostMessageAction {
    // Every frame without PixiJS keeps reporting 'inactive' while it polls, that is only news
    // when it concerns a frame we thought was active.
    const wasActive = this._frames.delete(frameId);

    if (wasActive && this._current === frameId) {
      this._current = this._pick();
      return this._current === null ? 'pass' : 'retarget';
    }

    // another frame is still running PixiJS, so the page as a whole is still active
    return this._frames.size > 0 ? 'ignore' : 'pass';
  }

  private _pick() {
    if (this._frames.size === 0) return null;
    return Math.min(...this._frames.keys());
  }
}
