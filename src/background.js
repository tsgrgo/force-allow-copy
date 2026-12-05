// When an extension updates, content scripts are cleared
chrome.runtime.onInstalled.addListener(updateContentScripts);

// Permission for a site is added or removed
chrome.permissions.onAdded.addListener(updateContentScripts);
chrome.permissions.onRemoved.addListener(updateContentScripts);

//////////////////////////////////////////////////////////////////////////////

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
	// Enable
	if (message.type === 'enable-site') {
		enableSite(message.hostname, message.tabId)
			.then(enabled => sendResponse({ enabled }))
			.catch(error => sendResponse({ error: error.message }));
		return true;
	}

	// disable
	else if (message.type === 'disable-site') {
		disableSite(message.hostname, message.tabId)
			.then(enabled => sendResponse({ enabled }))
			.catch(error => sendResponse({ error: error.message }));
		return true;
	}

	// sites
	else if (message.type === 'get-sites') {
		getEnabledSites()
			.then(sites => sendResponse({ sites }))
			.catch(error => sendResponse({ error: error.message }));
		return true;
	}
});

//////////////////////////////////////////////////////////////////////////////

async function enableSite(hostname, tabId) {
	const origins = getOriginsFromHostname(hostname);

	// Request permission
	const isAllowed = await chrome.permissions.request({ origins });
	if (!isAllowed) return false;

	await updateContentScripts();
	await reloadSite(hostname, tabId);
	return true;
}

async function disableSite(hostname, tabId) {
	await chrome.permissions.remove({
		origins: getOriginsFromHostname(hostname)
	});
	await updateContentScripts();
	await reloadSite(hostname, tabId);
	return false;
}

async function getOriginsFromHostname(hostname) {
	return [`http://${hostname}/*`, `https://${hostname}/*`];
}

async function reloadSite(hostname, tabId) {
	if (tabId == null) return;
	const tab = await chrome.tabs.get(tabId);
	if (tab.url && new URL(tab.url).hostname === hostname)
		await chrome.tabs.reload(tabId);
}

/**
 * Get sites that we have permission for (enabled sites)
 * @returns {Promise<string[]>}
 */
async function getEnabledSites() {
	const { origins = [] } = await chrome.permissions.getAll();
	const sites = new Set();

	for (const origin of origins) {
		const hostname = origin.split('/')[2];
		sites.add(hostname);
	}

	return [...sites.values()].sort();
}

//////////////////////////////////////////////////////////////////////////////

let pendingUpdate = Promise.resolve();

function updateContentScripts() {
	// make sure we only do 1 update (async) at a time
	const update = pendingUpdate.then(handleUpdateContentScripts);
	pendingUpdate = update.catch(console.error);
	return update;
}

async function handleUpdateContentScripts() {
	const sites = await getEnabledSites();

	const registeredScripts =
		await chrome.scripting.getRegisteredContentScripts();

	const removedSites = registeredScripts
		.filter(script => !sites.has(script.id))
		.map(script => script.id);

	// Remove for all removed sites
	if (removedSites.length) {
		await chrome.scripting.unregisterContentScripts({ ids: removedSites });
	}

	// Add for all enabled sites
	for (const site of sites) {
		if (registeredScripts.some(script => script.id === site)) continue;

		await chrome.scripting.registerContentScripts([
			{
				id: site,
				matches: getOriginsFromHostname(site),
				js: ['enable.js'],
				css: ['enable.css'],
				runAt: 'document_start',
				world: 'MAIN',
				allFrames: true,
				matchOriginAsFallback: true,
				persistAcrossSessions: true
			}
		]);
	}
}
