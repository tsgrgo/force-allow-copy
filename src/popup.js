const toggleButton = document.querySelector('#toggle');
const statusMessage = document.querySelector('#status');
const siteLabel = document.querySelector('#site');
const siteList = document.querySelector('#sites');
const siteControl = document.querySelector('.site-control');
const sitesDetails = document.querySelector('details');

let activeHostname;
let isEnabled = false;

//////////////////////////////////////////////////////////////////////////////

toggleButton.addEventListener('click', handleToggleClick);

function setStatusMessage(message) {
	statusMessage.textContent = message;
}

function setToggleButtonState(enabled) {
	isEnabled = enabled;
	toggleButton.setAttribute('aria-checked', String(enabled));
	toggleButton.title = enabled
		? 'Disable on this site'
		: 'Enable on this site';
}

/**
 * @param {string[]} sites
 */
function renderEnabledSites(sites) {
	siteList.replaceChildren();

	if (sites.length === 0) {
		siteList.textContent = 'Open on a website to enable copy for that site';
		return;
	}

	for (const site of sites) {
		const siteItem = document.createElement('li');
		const hostnameLabel = document.createElement('span');

		hostnameLabel.textContent = site;

		const removeButton = document.createElement('button');
		removeButton.textContent = 'Remove';
		removeButton.addEventListener('click', async () => {
			removeButton.disabled = true;
			try {
				await disableSite(site);
				await refreshPopup();
			} catch (error) {
				setStatusMessage(error.message);
				removeButton.disabled = false;
			}
		});

		siteItem.append(hostnameLabel, removeButton);
		siteList.append(siteItem);
	}
}

//////////////////////////////////////////////////////////////////////////////

async function handleToggleClick() {
	toggleButton.disabled = true;
	setStatusMessage('');

	try {
		if (isEnabled) {
			await disableSite(activeHostname);
		} else {
			const success = await enableSite(activeHostname);
			if (!success) setStatusMessage('Site access was not granted.');
		}
	} catch (error) {
		setStatusMessage(error.message);
	} finally {
		try {
			await refreshPopup();
		} catch (error) {
			setStatusMessage(error.message);
			toggleButton.disabled = !activeHostname;
		}
	}
}

async function refreshPopup() {
	const enabledSites = await getEnabledSites();
	renderEnabledSites(enabledSites);

	const isEnabledForCurrent = enabledSites.includes(activeHostname);
	setToggleButtonState(isEnabledForCurrent);

	toggleButton.disabled = !activeHostname;
}

//////////////////////////////////////////////////////////////////////////////

function getWebsiteHostname(url) {
	try {
		const { protocol, hostname } = new URL(url);
		return ['http:', 'https:'].includes(protocol) ? hostname : '';
	} catch {
		return '';
	}
}

async function initializePopup() {
	try {
		const [activeTab] = await chrome.tabs.query({
			active: true,
			currentWindow: true
		});

		activeHostname = getWebsiteHostname(activeTab?.url);
		siteLabel.textContent = activeHostname;
		siteControl.hidden = !activeHostname;
		sitesDetails.open = !activeHostname;

		await refreshPopup();
	} catch (error) {
		setStatusMessage(error.message);
	}
}

initializePopup();

//////////////////////////////////////////////////////////////////////////////

/**
 * Get enabled sites
 * @returns {Promise<string[]>}
 */
async function getEnabledSites() {
	const res = await chrome.runtime.sendMessage({ type: 'get-sites' });
	if (res?.error) throw new Error(res.error);
	return res?.sites ?? [];
}

/**
 * Disable a site
 * @param {String} hostname
 */
async function disableSite(hostname) {
	const res = await chrome.runtime.sendMessage({
		type: 'disable-site',
		hostname
	});

	if (res?.error) throw new Error(res.error);
}

/**
 * Enable a site
 * @param {String} hostname
 * @returns {Promise<Boolean>}
 */
async function enableSite(hostname) {
	const res = await chrome.runtime.sendMessage({
		type: 'enable-site',
		hostname
	});

	if (res?.error) throw new Error(res.error);
	return res?.enabled;
}
