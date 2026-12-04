/* Persistent content-script registrations are the enabled-site list. No storage or worker. */
const toggleButton = document.querySelector('#toggle');
const statusMessage = document.querySelector('#status');
const siteLabel = document.querySelector('#site');
const siteList = document.querySelector('#sites');
let activeTab;
let activeHostname;
let isEnabled = false;

function getSitePatterns(hostname) {
  return [`http://${hostname}/*`, `https://${hostname}/*`];
}

async function getEnabledSites() {
  const { enabledSites = [] } = await chrome.storage.local.get('enabledSites');
  return enabledSites;
}

async function saveSite(hostname, isEnabled) {
  // Coordinate writes from popups in different windows without worker messages.
  await navigator.locks.request('enabled-sites', async () => {
    const sites = new Set(await getEnabledSites());
    if (isEnabled) sites.add(hostname);
    else sites.delete(hostname);
    await chrome.storage.local.set({ enabledSites: [...sites].sort() });
  });
}

async function disableSite(hostname) {
  await saveSite(hostname, false);
  await chrome.permissions.remove({ origins: getSitePatterns(hostname) });
}

async function refreshPopup() {
  const sites = await Promise.all((await getEnabledSites()).map(async hostname => ({
    hostname,
    hasAccess: await chrome.permissions.contains({ origins: getSitePatterns(hostname) })
  })));
  const activeSite = sites.find(site => site.hostname === activeHostname);
  isEnabled = Boolean(activeSite?.hasAccess);
  toggleButton.setAttribute('aria-checked', String(isEnabled));
  toggleButton.title = isEnabled ? 'Disable and reload this tab' : 'Enable on this site';
  document.querySelector('#reload-note').hidden = !isEnabled;
  toggleButton.disabled = !activeHostname;
  renderEnabledSites(sites);
}

function renderEnabledSites(sites) {
  siteList.replaceChildren();
  for (const { hostname, hasAccess } of sites) {
    const siteItem = document.createElement('li');
    const hostnameLabel = document.createElement('span');
    hostnameLabel.textContent = hasAccess ? hostname : `${hostname} (access needed)`;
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
  await saveSite(hostname, true);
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
    try {
      await refreshPopup();
    } catch (error) {
      statusMessage.textContent = error.message;
      toggleButton.disabled = !activeHostname;
    }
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
