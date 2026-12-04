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

function setToggleState(enabled) {
	isEnabled = enabled;
	toggleButton.setAttribute('aria-checked', String(enabled));
	toggleButton.title = enabled
		? 'Disable on this site'
		: 'Enable on this site';
}

async function getEnabledSites() {
	const { enabledSites = [] } =
		await chrome.storage.local.get('enabledSites');
	return enabledSites;
}

async function disableSite(hostname) {
	const response = await chrome.runtime.sendMessage({
		type: 'disable-site',
		hostname,
		tabId: hostname === activeHostname ? activeTab.id : null
	});

	if (response?.error) throw new Error(response.error);
}

async function enableSite(hostname) {
	const response = await chrome.runtime.sendMessage({
		type: 'enable-site',
		hostname,
		tabId: activeTab.id
	});

	if (response?.error) throw new Error(response.error);

	if (!response?.enabled) {
		statusMessage.textContent = 'Site access was not granted.';
	}
}

async function refreshPopup() {
	const sites = await Promise.all(
		(await getEnabledSites()).map(async hostname => ({
			hostname,
			hasAccess: await chrome.permissions.contains({
				origins: getSitePatterns(hostname)
			})
		}))
	);

	const activeSite = sites.find(site => site.hostname === activeHostname);
	setToggleState(Boolean(activeSite?.hasAccess));
	toggleButton.disabled = !activeHostname;

	renderEnabledSites(sites);
}

function renderEnabledSites(sites) {
	siteList.replaceChildren();

	for (const { hostname, hasAccess } of sites) {
		const siteItem = document.createElement('li');
		const hostnameLabel = document.createElement('span');

		hostnameLabel.textContent = hasAccess
			? hostname
			: `${hostname} (access needed)`;

		const removeButton = document.createElement('button');
		removeButton.textContent = 'Remove';
		removeButton.addEventListener('click', async () => {
			removeButton.disabled = true;
			try {
				await disableSite(hostname);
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

toggleButton.addEventListener('click', async () => {
	toggleButton.disabled = true;
	statusMessage.textContent = '';

	try {
		if (isEnabled) {
			await disableSite(activeHostname);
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
		[activeTab] = await chrome.tabs.query({
			active: true,
			currentWindow: true
		});

		const url = new URL(activeTab.url);

		if (!['http:', 'https:'].includes(url.protocol)) {
			siteLabel.textContent =
				'Open an ordinary website to enable copying.';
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
