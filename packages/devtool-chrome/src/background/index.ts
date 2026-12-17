import { DevtoolMessage } from '@devtool/frontend/types';
import { convertPostMessage, convertPostMessageData } from '../messageUtils';

interface Message {
  method: DevtoolMessage;
  data: string;
  tabId?: number;
  /** Set by the content script of the frame that sent the message */
  frameUrl?: string;
}

interface IconPath {
  [key: number]: string;
}

function setIconAndPopup(type: DevtoolMessage, tabId: number) {
  const state = type === DevtoolMessage.active ? 'active' : 'inactive';
  const iconPath: IconPath = {
    16: `./pixi-icon-${state}-16.png`,
    48: `./pixi-icon-${state}-48.png`,
    128: `./pixi-icon-${state}-128.png`,
  };

  const title = type === DevtoolMessage.inactive ? 'PixiJS not active on this page' : 'PixiJS active on this page';

  chrome.action.setIcon({ tabId, path: iconPath });
  chrome.action.setTitle({ tabId, title });
}

/**
 * The script that detects PixiJS has to be in the page's own world and run before any script of the page, otherwise
 * apps that create their renderer straight away (before DOMContentLoaded) are missed: PixiJS only calls the
 * `__PIXI_APP_INIT__`/`__PIXI_RENDERER_INIT__` hooks if they already exist when the renderer is created.
 * A static `world: "MAIN"` content script can't be declared in the manifest because the vite crx plugin does not
 * support it (and this file is built separately), so it is registered here.
 */
const INJECT_SCRIPT: chrome.scripting.RegisteredContentScript = {
  id: 'pixi-devtools-inject',
  js: ['inject/index.js'],
  matches: ['<all_urls>'],
  runAt: 'document_start',
  world: 'MAIN',
  allFrames: true,
  matchOriginAsFallback: true,
  persistAcrossSessions: true,
};

async function doRegisterInjectScript() {
  try {
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [INJECT_SCRIPT.id] });
    if (registered.length > 0) {
      // registered by a previous version or session, make sure it is up to date
      await chrome.scripting.updateContentScripts([INJECT_SCRIPT]);
    } else {
      await chrome.scripting.registerContentScripts([INJECT_SCRIPT]);
    }
  } catch (error) {
    console.error('[Pixi Devtool] Failed to register the inject script, please submit an issue', error);
  }
}

// On install the service worker start and `onInstalled` both ask for the registration at the same time, and two
// concurrent registrations of the same id fail with "Duplicate script ID". Share the run that is in flight instead.
let registering: Promise<void> | undefined;
function registerInjectScript() {
  registering ??= doRegisterInjectScript().finally(() => {
    registering = undefined;
  });
  return registering;
}

// the service worker is started again for each event, only the first run of it has to do something
// but checking is cheap and makes sure we recover from a missing registration (extension update, browser profile reset)
registerInjectScript();
chrome.runtime.onInstalled.addListener(() => {
  registerInjectScript();
});

const devtoolConnections: Record<string, chrome.runtime.Port> = {};

// Create a connection to the background page
chrome.runtime.onConnect.addListener(function (port) {
  if (port.name !== 'devtools-connection') return;

  const extensionListener = function (message: any) {
    // The original connection event doesn't include the tab ID of the
    // DevTools page, so we need to send it explicitly.
    if (message.name == 'init') {
      devtoolConnections[message.tabId] = port;
      return;
    }
  };

  // Listen to messages sent from the DevTools page
  port.onMessage.addListener(extensionListener);

  port.onDisconnect.addListener(function (port) {
    port.onMessage.removeListener(extensionListener);

    const tabs = Object.keys(devtoolConnections);
    for (let i = 0, len = tabs.length; i < len; i++) {
      if (devtoolConnections[tabs[i]] === port) {
        const tabId = parseInt(tabs[i], 10);
        chrome.tabs.sendMessage(tabId, { id: 'pixi-devtools', method: 'panelClosed' });
        delete devtoolConnections[tabs[i]];
        break;
      }
    }
  });
});

// Receive message from content script and relay to the devTools page for the
// current tab
chrome.runtime.onMessage.addListener((request: Message, sender: chrome.runtime.MessageSender, sendResponse) => {
  const converted = convertPostMessageData(request);

  // The panel asks every frame of its tab to announce itself again if it runs PixiJS
  if (converted.method === DevtoolMessage.probe && request.tabId) {
    chrome.tabs.sendMessage(request.tabId, { id: 'pixi-devtools', method: 'probe' }).catch(() => {
      // no content script in the tab (e.g. a chrome:// page), nothing to probe
    });
    sendResponse({ status: 'success' });
    return true;
  }

  if (converted.method === DevtoolMessage.active) {
    setIconAndPopup(DevtoolMessage.active, sender.tab?.id ?? 0);
  }

  // Messages from content scripts should have sender.tab set
  if (sender.tab || request.tabId) {
    const tabId = sender.tab?.id ?? request.tabId!;
    if (tabId in devtoolConnections) {
      const message = convertPostMessage(converted.method, converted.data);
      // the content script runs in every frame, tell the panel which one the message came from
      const frame = sender.tab ? { frameId: sender.frameId, frameUrl: request.frameUrl ?? sender.url } : {};
      devtoolConnections[tabId].postMessage({
        id: 'pixi-devtools',
        tabId: sender.tab?.id ?? request.tabId,
        ...frame,
        ...message,
      });
      // Send a response back to the sender
      sendResponse({ status: 'success' });
    } else {
      sendResponse({ status: 'error', message: 'Tab not found in connection list.' });
    }
  } else {
    sendResponse({ status: 'error', message: 'sender.tab not defined.' });
  }
  return true;
});

// update icon and popup when the active tab changes
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.active && changeInfo.status === 'loading') {
    setIconAndPopup(DevtoolMessage.inactive, tabId);
    if (tabId in devtoolConnections) {
      const message = convertPostMessage(DevtoolMessage.inactive, {});
      devtoolConnections[tabId].postMessage({
        id: 'pixi-devtools',
        tabId,
        ...message,
      });
    }
  }
  if (tab.active && changeInfo.status === 'complete') {
    // send a message to the devtools to reload the page
    if (tabId in devtoolConnections) {
      const message = convertPostMessage(DevtoolMessage.pageReload, {});
      devtoolConnections[tabId].postMessage({
        id: 'pixi-devtools',
        tabId,
        ...message,
      });
    }
    // You can perform additional actions here
  }
});
