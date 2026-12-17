import { DevtoolMessage } from '@devtool/frontend/types';
import { convertPostMessage, convertPostMessageData } from '../messageUtils';

function injectScript(file_path: string, tag: string) {
  // this content script runs in every frame, some of which (e.g. an early about:blank) have no body yet
  const node = document.getElementsByTagName(tag)[0] ?? document.documentElement;

  if (!node) {
    console.error('[Pixi Devtool] Failed to inject script, please submit an issue');
    return;
  }

  const script = document.createElement('script');
  script.setAttribute('type', 'text/javascript');
  script.setAttribute('src', file_path);
  node.appendChild(script);
}

// Note: the script that detects PixiJS (inject/index.js) is not injected from here, the background registers it as a
// content script for the page's own world so it runs before the scripts of the page (see background/index.ts).
// This content script (in an isolated world) only relays its messages.

function relayMessage(event: MessageEvent) {
  // We only accept messages from ourselves
  if (event.source !== window || !event.data?.method) {
    return;
  }

  // After the extension is reloaded or updated this (orphaned) content script stays in the page, but it can no
  // longer reach the extension. Stop relaying instead of throwing "Extension context invalidated" for every message.
  if (!chrome.runtime?.id) {
    window.removeEventListener('message', relayMessage, false);
    return;
  }

  const converted = convertPostMessageData(event.data);

  if (!converted.method.startsWith('pixi-')) return;
  // pass the message to the background, along with the url of this frame so that the panel
  // can target it (the background adds the frame id from the message sender)
  const message = convertPostMessage(converted.method, converted.data);
  // best effort: it fails if the background is not listening (yet), there is nothing to do about that
  chrome.runtime.sendMessage({ ...message, frameUrl: window.location.href }).catch(() => {});
}

window.addEventListener('message', relayMessage, false);

chrome.runtime.onMessage.addListener(function (message) {
  if (message.method === 'panelClosed') {
    injectScript(chrome.runtime.getURL('inject/index2.js'), 'body');
  } else if (message.method === 'probe') {
    // forward to the injected script (which lives in the page's world) so it can re-announce itself
    window.postMessage(convertPostMessage(DevtoolMessage.probe, {}), '*');
  }
});
