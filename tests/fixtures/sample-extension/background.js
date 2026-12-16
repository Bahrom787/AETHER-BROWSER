chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.ping) sendResponse({ pong: true });
});
