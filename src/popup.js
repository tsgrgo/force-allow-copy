/* Persistent content-script registrations are the enabled-site list. No storage or worker. */
const toggleButton = document.querySelector('#toggle');
const statusMessage = document.querySelector('#status');
const siteLabel = document.querySelector('#site');
const siteList = document.querySelector('#sites');
const scriptIdPrefix = 'site-';
let activeTab;
let activeHostname;
let isEnabled = false;

function getSitePatterns(hostname) {
  return [`http://${hostname}/*`, `https://${hostname}/*`];
}

function getScriptId(hostname) {
  return `${scriptIdPrefix}${hostname}`;
}

async function disableSite(hostname) {
  await chrome.scripting.unregisterContentScripts({ ids: [getScriptId(hostname)] });
  await chrome.permissions.remove({ origins: getSitePatterns(hostname) });
}

async function refreshPopup() {
  const registeredScripts = await chrome.scripting.getRegisteredContentScripts();
  isEnabled = registeredScripts.some(script => script.id === getScriptId(activeHostname));
  toggleButton.setAttribute('aria-checked', String(isEnabled));
  toggleButton.title = isEnabled ? 'Disable and reload this tab' : 'Enable on this site';
  document.querySelector('#reload-note').hidden = !isEnabled;
  toggleButton.disabled = !activeHostname;
  renderEnabledSites(registeredScripts);
}

function renderEnabledSites(registeredScripts) {
  siteList.replaceChildren();
  for (const script of registeredScripts) {
    if (!script.id.startsWith(scriptIdPrefix)) continue;
    const hostname = script.id.slice(scriptIdPrefix.length);
    const siteItem = document.createElement('li');
    const hostnameLabel = document.createElement('span');
    hostnameLabel.textContent = hostname;
    const removeButton = document.createElement('button');
    removeButton.textContent = 'Remove';
    removeButton.addEventListener('click', async () => {
      removeButton.disabled = true;
      try {
        await disableSite(hostname);
        if (hostname === activeHostname) await chrome.tabs.reload(activeTab.id);
        await refreshPopup();
      } catch (error) {
        statusMessage.textContent = error.message;
        removeButton.disabled = false;
      }
    });
    siteItem.append(hostnameLabel, removeButton);
    siteList.append(siteItem);
  }
  if (!siteList.children.length) siteList.textContent = 'No sites enabled.';
}

async function enableSite(hostname) {
  // Request directly from the click so Chrome retains the user gesture.
  const hasPermission = await chrome.permissions.request({ origins: getSitePatterns(hostname) });
  if (!hasPermission) {
    statusMessage.textContent = 'Site access was not granted.';
    return;
  }
  try {
    await chrome.scripting.registerContentScripts([{
      id: getScriptId(hostname),
      matches: getSitePatterns(hostname),
      js: ['enable.js'],
      css: ['enable.css'],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: true,
      matchOriginAsFallback: true,
      persistAcrossSessions: true
    }]);
  } catch (error) {
    await chrome.permissions.remove({ origins: getSitePatterns(hostname) });
    throw error;
  }
  try {
    const target = { tabId: activeTab.id, allFrames: true };
    await chrome.scripting.insertCSS({ target, files: ['enable.css'], origin: 'USER' });
    await chrome.scripting.executeScript({ target, files: ['enable.js'], world: 'MAIN' });
    statusMessage.textContent = 'Enabled. Reload if the page still blocks copying.';
  } catch {
    statusMessage.textContent = 'Enabled for future loads. Reload this page to apply.';
  }
}

toggleButton.addEventListener('click', async () => {
  toggleButton.disabled = true;
  statusMessage.textContent = '';
  try {
    if (isEnabled) {
      await disableSite(activeHostname);
      await chrome.tabs.reload(activeTab.id);
    } else {
      await enableSite(activeHostname);
    }
  } catch (error) {
    statusMessage.textContent = error.message;
  } finally {
    await refreshPopup();
  }
});

async function initializePopup() {
  try {
    [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(activeTab.url);
    if (!['http:', 'https:'].includes(url.protocol)) {
      siteLabel.textContent = 'Open an ordinary website to enable copying.';
    } else {
      activeHostname = url.hostname;
      siteLabel.textContent = activeHostname;
    }
    await refreshPopup();
  } catch (error) {
    statusMessage.textContent = error.message;
  }
}

initializePopup();
