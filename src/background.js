async function getEnabledSites() {
	const { enabledSites = [] } =
		await chrome.storage.local.get('enabledSites');
	return enabledSites;
}

async function getAllowedSites() {
	const allowedSites = [];
	for (const hostname of await getEnabledSites()) {
		const matches = [`http://${hostname}/*`, `https://${hostname}/*`];
		if (await chrome.permissions.contains({ origins: matches })) {
			allowedSites.push({ hostname, matches });
		}
	}
	return allowedSites;
}

async function reloadSite(hostname, tabId) {
	if (tabId == null) return;
	const tab = await chrome.tabs.get(tabId);
	if (tab.url && new URL(tab.url).hostname === hostname)
		await chrome.tabs.reload(tabId);
}

async function enableSite(hostname, tabId) {
	const origins = [`http://${hostname}/*`, `https://${hostname}/*`];

	if (!(await chrome.permissions.request({ origins }))) return false;

	await saveSite(hostname, true);
	await scheduleUpdate();
	await reloadSite(hostname, tabId);
	return true;
}

async function disableSite(hostname, tabId) {
	await saveSite(hostname, false);
	await chrome.permissions.remove({
		origins: [`http://${hostname}/*`, `https://${hostname}/*`]
	});
	await scheduleUpdate();
	await reloadSite(hostname, tabId);
	return false;
}

async function saveSite(hostname, enabled) {
	await navigator.locks.request('enabled-sites', async () => {
		const sites = new Set(await getEnabledSites());

		if (enabled) {
			sites.add(hostname);
		} else {
			sites.delete(hostname);
		}

		await chrome.storage.local.set({ enabledSites: [...sites].sort() });
	});
}

//////////////////////////////////////////////////////////////////////////////

async function updateAllowedSites() {
	const allowedSites = await getAllowedSites();

	const registeredScripts =
		await chrome.scripting.getRegisteredContentScripts();

	const desiredIds = new Set(
		allowedSites.map(site => `site-${site.hostname}`)
	);

	const removedIds = registeredScripts
		.filter(
			script =>
				script.id.startsWith('site-') && !desiredIds.has(script.id)
		)
		.map(script => script.id);

	if (removedIds.length) {
		await chrome.scripting.unregisterContentScripts({ ids: removedIds });
	}

	for (const { hostname, matches } of allowedSites) {
		if (registeredScripts.some(script => script.id === `site-${hostname}`))
			continue;

		await chrome.scripting.registerContentScripts([
			{
				id: `site-${hostname}`,
				matches,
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

let pendingUpdate = Promise.resolve();

function scheduleUpdate() {
	// make sure we only do 1 update at a time
	const update = pendingUpdate.then(updateAllowedSites);
	pendingUpdate = update.catch(console.error);
	return update;
}

//////////////////////////////////////////////////////////////////////////////

chrome.runtime.onInstalled.addListener(scheduleUpdate);
chrome.runtime.onStartup.addListener(scheduleUpdate);

chrome.permissions.onAdded.addListener(scheduleUpdate);
chrome.permissions.onRemoved.addListener(scheduleUpdate);

chrome.storage.onChanged.addListener((changes, area) => {
	if (area === 'local' && changes.enabledSites) scheduleUpdate();
});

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
		getAllowedSites()
			.then(sites =>
				sendResponse({ sites: sites.map(site => site.hostname) })
			)
			.catch(error => sendResponse({ error: error.message }));
		return true;
	}
});
