/* FixMyDoc Manifest V3 background service worker: opens FixMyDoc Studio in a full browser tab on toolbar click */
'use strict';

chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('index.html');
  await chrome.tabs.create({ url });
});
