import type { BridgeFn } from './lib/utils';
import type { TextureState } from './pages/assets/assets';
import type { PermanentRenderingStateKeys, RenderingState } from './pages/rendering/rendering';
import type { SceneState } from './pages/scene/scene';
import type { ButtonMetadata, PixiMetadata } from '@pixi/devtools';

export enum DevtoolMessage {
  active = 'pixi-active',
  inactive = 'pixi-inactive',
  stateUpdate = 'pixi-state-update',
  pulse = 'pixi-pulse',

  panelShown = 'devtool:panelShown',
  panelHidden = 'devtool:panelHidden',

  pageReload = 'devtool:pageReload',

  overlayStateUpdate = 'pixi-overlay-state-update',

  /** Asks every frame of the inspected tab to re-announce itself if it is running PixiJS */
  probe = 'devtool:probe',
}

/**
 * What the host (e.g. the chrome extension panel) wants the App to do with a message it has just inspected.
 * - `pass`: handle the message as usual
 * - `ignore`: drop the message (e.g. it came from a frame that is not being inspected)
 * - `retarget`: the inspected frame changed, reset the state and hook into the new frame
 */
export type HostMessageAction = 'pass' | 'ignore' | 'retarget';

/** Optional hooks the host of the App can provide, e.g. to choose which frame of the page the bridge talks to */
export interface PanelHost {
  /** Called once the App is connected and listening for messages */
  onConnect?: () => void;
  /** Called with every message from the page, before the App handles it */
  onMessage?: (message: { method: string; frameId?: number; frameUrl?: string }) => HostMessageAction;
}

export type SceneGraphEntry = {
  id: string;
  name: string;
  metadata: PixiMetadata;
  children: SceneGraphEntry[];
};

export interface GlobalDevtoolState {
  active: boolean;
  setActive: (active: DevtoolState['active']) => void;
  version: string | null;
  setVersion: (version: DevtoolState['version']) => void;
}

export interface DevtoolState extends GlobalDevtoolState, SceneState, TextureState, RenderingState {
  chromeProxy: typeof chrome | null;
  setChromeProxy: (chromeProxy: DevtoolState['chromeProxy']) => void;

  version: string | null;
  setVersion: (version: DevtoolState['version']) => void;

  sceneGraph: SceneGraphEntry | null;
  setSceneGraph: (sceneGraph: DevtoolState['sceneGraph']) => void;

  bridge: BridgeFn | null;
  setBridge: (bridge: DevtoolState['bridge']) => void;

  sceneTreeData: {
    buttons: ButtonMetadata[];
  } | null;
  setSceneTreeData: (data: DevtoolState['sceneTreeData']) => void;

  reset: () => void;
}

// Utility type to remove properties starting with 'set'
export type RemoveSetters<T> = {
  [K in keyof T as K extends `set${string}` ? never : K]: T[K];
};

export type DevtoolStateSelectors = Omit<
  RemoveSetters<DevtoolState>,
  'reset' | 'chromeProxy' | 'bridge' | PermanentRenderingStateKeys
>;
