// Reports which chrome.* APIs exist in this popup, and checks a few of them for real.
const names = ['runtime', 'storage', 'tabs', 'scripting', 'action', 'i18n', 'management', 'permissions', 'alarms', 'contextMenus', 'notifications', 'sidePanel'];
const list = document.getElementById('apis');
for (const name of names) {
  const li = document.createElement('li');
  li.dataset.api = name;
  li.textContent = `${name}: ${typeof chrome !== 'undefined' && chrome[name] ? 'yes' : 'no'}`;
  list.appendChild(li);
}

chrome.storage.local
  .get('opened')
  .then(({ opened = 0 }) => chrome.storage.local.set({ opened: opened + 1 }).then(() => opened + 1))
  .then((n) => (document.getElementById('count').textContent = String(n)))
  .catch((e) => (document.getElementById('count').textContent = `error: ${e && e.message}`));

const background = document.getElementById('background');
const timer = setTimeout(() => (background.textContent = 'no answer'), 3000);
try {
  chrome.runtime
    .sendMessage({ ping: true })
    .then((reply) => {
      clearTimeout(timer);
      background.textContent = reply && reply.pong ? 'answered' : 'no answer';
    })
    .catch((e) => {
      clearTimeout(timer);
      background.textContent = `error: ${e && e.message}`;
    });
} catch (e) {
  clearTimeout(timer);
  background.textContent = `error: ${e && e.message}`;
}
