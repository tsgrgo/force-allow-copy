async function updateAllowedSites() {
	const { enabledSites = [] } =
		await chrome.storage.local.get('enabledSites');

	const registeredScripts =
		await chrome.scripting.getRegisteredContentScripts();

	const allowedSites = [];

	for (const hostname of enabledSites) {
		const matches = [`http://${hostname}/*`, `https://${hostname}/*`];
		if (await chrome.permissions.contains({ origins: matches })) {
			allowedSites.push({ hostname, matches });
		}
	}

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
	pendingUpdate = pendingUpdate.then(updateAllowedSites).catch(console.error);
}

chrome.runtime.onInstalled.addListener(scheduleUpdate);
chrome.runtime.onStartup.addListener(scheduleUpdate);
chrome.permissions.onAdded.addListener(scheduleUpdate);
chrome.permissions.onRemoved.addListener(scheduleUpdate);

chrome.storage.onChanged.addListener((changes, area) => {
	if (area === 'local' && changes.enabledSites) scheduleUpdate();
});
