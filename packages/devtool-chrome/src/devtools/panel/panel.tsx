import App from '@devtool/frontend/App';
import type { BridgeFn } from '@devtool/frontend/lib/utils';

import { createRoot } from 'react-dom/client';
import { FrameTarget } from './frameTarget';

// Finds out which frame of the page runs PixiJS, it might not be the top one (e.g. a game embedded in an iframe)
const frameTarget = new FrameTarget(chrome.devtools.inspectedWindow.tabId);

/**
 * Thanks pixi-inspector for this snippet
 * https://github.com/bfanger/pixi-inspector
 */
const bridge: BridgeFn = (code: string) =>
  new Promise((resolve, reject) => {
    const onResult = (result: unknown, err: any) => {
      if (err) {
        if (err instanceof Error) {
          reject(err);
        }
        reject(new Error(err.value || err.description || err.code) + `\n${code}`);
      }
      resolve(result as any);
    };

    // evaluates in the top frame unless PixiJS lives in a (possibly cross origin) iframe
    const frameURL = frameTarget.frameUrl;
    if (frameURL) {
      chrome.devtools.inspectedWindow.eval(code, { frameURL }, (result, err: any) => {
        // "Object not found": the iframe is gone or has another url now
        if (err?.isError && /not found/i.test(String(err.description ?? err.code ?? err.value ?? ''))) {
          frameTarget.onFrameNotFound();
        }
        onResult(result, err);
      });
    } else {
      chrome.devtools.inspectedWindow.eval(code, onResult);
    }
  });

const container = document.getElementById('app-container');
const root = createRoot(container!);
root.render(<App bridge={bridge} chromeProxy={chrome} host={frameTarget} />);

if (import.meta.env.DEV) {
  new EventSource('http://localhost:10808').addEventListener('change', () => {
    bridge('window.location.reload()');
    window.location.reload();
  });
}
