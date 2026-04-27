// NAME: Spotify Control Toolkit
// AUTHOR: David33
// DESCRIPTION: Local Song / Artist Blocker and placeholder Cleaner settings for Spicetify.

(function spotifyControlToolkit() {
    "use strict";

    const APP_NAME = "Spotify Control Toolkit";
    const STORAGE_KEY = "spotify-control-toolkit:config";
    const STYLE_ID = "sct-extension-style";
    const ROOT_ID = "sct-extension-root";
    const PANEL_ID = "sct-extension-panel";
    const MAX_LOG_ITEMS = 200;
    const AUTO_SKIP_COOLDOWN_MS = 300;
    const GLOBAL_SKIP_GAP_MS = 0;
    const BLOCKED_BY = {
        RIGHT_CLICK: "right-click menu",
        CURRENTLY_PLAYING: "currently playing fallback",
        MANUAL_IMPORT: "manual import",
    };

    let config;
    let panelOpen = false;
    let topbarButton = null;
    let lastAutoSkipKey = "";
    let lastAutoSkipAt = 0;
    let lastGlobalSkipAt = 0;
    let lastContextTrack = null;
    let lastContextPoint = { x: 0, y: 0 };
    let contextPopover = null;

    function waitForSpicetify() {
        if (!window.Spicetify || !Spicetify.Player) {
            setTimeout(waitForSpicetify, 100);
            return;
        }

        initialize();
    }

    function createDefaultConfig() {
        return {
            version: 1,
            settings: {
                autoSkipBlockedSongs: true,
                autoSkipBlockedArtists: true,
                cleaner: {
                    hidePodcasts: true,
                    hideAudiobooks: true,
                    hideSuggestedCards: true,
                    hideJumpBackIn: true,
                    enableKeywordFilters: true,
                    keepCleanerHistory: false,
                    keywords: [],
                },
            },
            blockedSongs: [],
            blockedArtists: [],
            blockedPodcasts: [],
            hiddenCleanerItems: [],
            activityLog: [],
        };
    }

    function loadConfig() {
        try {
            const rawValue = Spicetify.LocalStorage && typeof Spicetify.LocalStorage.get === "function"
                ? Spicetify.LocalStorage.get(STORAGE_KEY)
                : window.localStorage.getItem(STORAGE_KEY);
            return normalizeConfig(rawValue ? JSON.parse(rawValue) : null);
        } catch (_error) {
            return createDefaultConfig();
        }
    }

    function saveConfig() {
        try {
            if (Spicetify.LocalStorage && typeof Spicetify.LocalStorage.set === "function") {
                Spicetify.LocalStorage.set(STORAGE_KEY, JSON.stringify(config));
            } else {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
            }
        } catch (_error) {
            showNotification("Settings could not be saved", true);
        }
    }

    function normalizeConfig(rawConfig) {
        const defaults = createDefaultConfig();
        const source = rawConfig && typeof rawConfig === "object" ? rawConfig : {};
        const sourceSettings = source.settings && typeof source.settings === "object" ? source.settings : {};
        const sourceCleaner = sourceSettings.cleaner && typeof sourceSettings.cleaner === "object" ? sourceSettings.cleaner : {};

        return {
            version: Number(source.version) || defaults.version,
            settings: {
                autoSkipBlockedSongs: typeof sourceSettings.autoSkipBlockedSongs === "boolean"
                    ? sourceSettings.autoSkipBlockedSongs
                    : defaults.settings.autoSkipBlockedSongs,
                autoSkipBlockedArtists: typeof sourceSettings.autoSkipBlockedArtists === "boolean"
                    ? sourceSettings.autoSkipBlockedArtists
                    : defaults.settings.autoSkipBlockedArtists,
                cleaner: {
                    hidePodcasts: typeof sourceCleaner.hidePodcasts === "boolean" ? sourceCleaner.hidePodcasts : true,
                    hideAudiobooks: typeof sourceCleaner.hideAudiobooks === "boolean" ? sourceCleaner.hideAudiobooks : true,
                    hideSuggestedCards: typeof sourceCleaner.hideSuggestedCards === "boolean" ? sourceCleaner.hideSuggestedCards : true,
                    hideJumpBackIn: typeof sourceCleaner.hideJumpBackIn === "boolean" ? sourceCleaner.hideJumpBackIn : true,
                    enableKeywordFilters: typeof sourceCleaner.enableKeywordFilters === "boolean" ? sourceCleaner.enableKeywordFilters : true,
                    keepCleanerHistory: typeof sourceCleaner.keepCleanerHistory === "boolean" ? sourceCleaner.keepCleanerHistory : false,
                    keywords: Array.isArray(sourceCleaner.keywords) ? sourceCleaner.keywords.map(cleanText).filter(Boolean) : [],
                },
            },
            blockedSongs: normalizeSongList(source.blockedSongs),
            blockedArtists: normalizeArtistList(source.blockedArtists),
            blockedPodcasts: Array.isArray(source.blockedPodcasts) ? source.blockedPodcasts : [],
            hiddenCleanerItems: Array.isArray(source.hiddenCleanerItems) ? source.hiddenCleanerItems : [],
            activityLog: normalizeActivityLog(source.activityLog),
        };
    }

    function normalizeSongList(items) {
        if (!Array.isArray(items)) {
            return [];
        }

        return dedupeSongs(items.map((item) => ({
            id: cleanText(item && item.id) || createId("song"),
            title: cleanText(item && item.title),
            artist: cleanText(item && item.artist),
            trackUrl: cleanText(item && item.trackUrl),
            trackUri: cleanText(item && item.trackUri),
            blockedAt: cleanText(item && item.blockedAt) || new Date().toISOString(),
            blockedBy: normalizeBlockedBy(item && item.blockedBy),
        })).filter((item) => item.title || item.trackUri || item.trackUrl));
    }

    function normalizeArtistList(items) {
        if (!Array.isArray(items)) {
            return [];
        }

        return dedupeArtists(items.map((item) => ({
            id: cleanText(item && item.id) || createId("artist"),
            name: cleanText(item && item.name),
            artistUrl: cleanText(item && item.artistUrl),
            artistUri: cleanText(item && item.artistUri),
            blockedAt: cleanText(item && item.blockedAt) || new Date().toISOString(),
            blockedBy: normalizeBlockedBy(item && item.blockedBy),
        })).filter((item) => item.name || item.artistUri || item.artistUrl));
    }

    function normalizeActivityLog(items) {
        if (!Array.isArray(items)) {
            return [];
        }

        return items.map((item) => ({
            id: cleanText(item && item.id) || createId("log"),
            type: cleanText(item && item.type),
            description: cleanText(item && item.description),
            createdAt: cleanText(item && item.createdAt) || new Date().toISOString(),
        })).filter((item) => item.description).slice(0, MAX_LOG_ITEMS);
    }

    function normalizeBlockedBy(value) {
        const cleanedValue = cleanText(value);
        return Object.values(BLOCKED_BY).includes(cleanedValue) ? cleanedValue : BLOCKED_BY.MANUAL_IMPORT;
    }

    function cleanText(value) {
        return String(value || "").replace(/\s+/g, " ").trim();
    }

    function normalizeText(value) {
        return cleanText(value).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    }

    function normalizeUrl(value) {
        const cleanedValue = cleanText(value);
        if (!cleanedValue) {
            return "";
        }

        try {
            const url = new URL(cleanedValue, "https://open.spotify.com");
            url.search = "";
            url.hash = "";
            return url.toString().replace(/\/$/, "");
        } catch (_error) {
            return cleanedValue.replace(/[?#].*$/, "").replace(/\/$/, "");
        }
    }

    function escapeHtml(value) {
        return cleanText(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function createId(prefix) {
        return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    }

    function getTrackUrl(trackUri) {
        const id = cleanText(trackUri).split(":")[2] || "";
        return id ? `https://open.spotify.com/track/${id}` : "";
    }

    function getArtistUrl(artistUri) {
        const id = cleanText(artistUri).split(":")[2] || "";
        return id ? `https://open.spotify.com/artist/${id}` : "";
    }

    function getSongIdentityKeys(song) {
        const keys = [];
        const trackUri = normalizeText(song && song.trackUri);
        const trackUrl = normalizeUrl(song && song.trackUrl);
        const title = normalizeText(song && song.title);
        const artist = normalizeText(song && song.artist);

        if (trackUri) {
            keys.push(`uri:${trackUri}`);
        }
        if (trackUrl) {
            keys.push(`url:${trackUrl}`);
        }
        if (title || artist) {
            keys.push(`fallback:${title}::${artist}`);
        }

        return keys;
    }

    function getSongKey(song) {
        return getSongIdentityKeys(song)[0] || `fallback:${normalizeText(song && song.title)}::${normalizeText(song && song.artist)}`;
    }

    function getArtistIdentityKeys(artist) {
        const keys = [];
        const artistUri = normalizeText(artist && artist.artistUri);
        const artistUrl = normalizeUrl(artist && artist.artistUrl);
        const name = normalizeText(artist && artist.name);

        if (artistUri) {
            keys.push(`uri:${artistUri}`);
        }
        if (artistUrl) {
            keys.push(`url:${artistUrl}`);
        }
        if (name) {
            keys.push(`fallback:${name}`);
        }

        return keys;
    }

    function hasSharedSongIdentity(firstSong, secondSong) {
        const firstKeys = new Set(getSongIdentityKeys(firstSong));
        return getSongIdentityKeys(secondSong).some((key) => firstKeys.has(key));
    }

    function hasSharedArtistIdentity(firstArtist, secondArtist) {
        const firstKeys = new Set(getArtistIdentityKeys(firstArtist));
        return getArtistIdentityKeys(secondArtist).some((key) => firstKeys.has(key));
    }

    function dedupeSongs(items) {
        const seen = new Set();
        return items.filter((item) => {
            const keys = getSongIdentityKeys(item);
            if (keys.some((key) => seen.has(key))) {
                return false;
            }
            keys.forEach((key) => seen.add(key));
            return true;
        });
    }

    function dedupeArtists(items) {
        const seen = new Set();
        return items.filter((item) => {
            const keys = getArtistIdentityKeys(item);
            if (keys.some((key) => seen.has(key))) {
                return false;
            }
            keys.forEach((key) => seen.add(key));
            return true;
        });
    }

    function splitArtistNames(value) {
        return Array.from(new Set(cleanText(value)
            .split(/\s*(?:,|\u2022|\u00b7|&|\+|\band\b|\bfeat\.?\b|\bfeaturing\b)\s*/i)
            .map((name) => cleanText(name).replace(/^(e|explicit)\s+/i, "").replace(/\s+(music video|official video|official audio|audio|video)$/i, ""))
            .filter((name) => name && !/^(e|explicit|music video|official video|official audio|audio|video)$/i.test(name))));
    }

    function getUriType(uri) {
        const parsed = parseSpotifyUri(uri);
        return parsed ? parsed.type : "";
    }

    function parseSpotifyUri(uri) {
        const cleanedUri = cleanText(uri);
        if (!cleanedUri) {
            return null;
        }

        if (Spicetify.URI && typeof Spicetify.URI.fromString === "function") {
            try {
                const parsed = Spicetify.URI.fromString(cleanedUri);
                if (parsed && parsed.type) {
                    return parsed;
                }
            } catch (_error) {
                // Fallback below handles simple Spotify URIs.
            }
        }

        const match = cleanedUri.match(/^spotify:([^:]+):(.+)$/);
        if (!match) {
            return null;
        }

        return {
            type: match[1],
            id: match[2],
            uri: cleanedUri,
        };
    }

    function getCurrentTrack() {
        const item = Spicetify.Player && Spicetify.Player.data && Spicetify.Player.data.item;
        if (!item) {
            return null;
        }

        const artistItems = getArtistItemsFromTrack(item);
        const firstArtist = artistItems[0] || {};

        return normalizeTrack({
            title: item.name || item.title,
            artist: artistItems.map((artist) => artist.name).filter(Boolean).join(", "),
            trackUri: item.uri,
            trackUrl: getTrackUrl(item.uri),
            artistUri: firstArtist.uri || "",
            artistUrl: getArtistUrl(firstArtist.uri || ""),
        });
    }

    function getArtistItemsFromTrack(item) {
        const possibleArtists = item.artists || item.metadata?.artists || item.album?.artists || [];
        if (Array.isArray(possibleArtists)) {
            return possibleArtists.map((artist) => ({
                name: cleanText(artist.name || artist.profile?.name || artist),
                uri: cleanText(artist.uri),
            })).filter((artist) => artist.name || artist.uri);
        }

        const artistName = item.artistName || item.metadata?.artist_name || item.metadata?.artist || "";
        return splitArtistNames(artistName).map((name) => ({ name, uri: "" }));
    }

    function normalizeTrack(track) {
        if (!track || typeof track !== "object") {
            return null;
        }

        return {
            title: cleanText(track.title),
            artist: cleanText(track.artist),
            trackUrl: normalizeUrl(track.trackUrl),
            trackUri: cleanText(track.trackUri),
            artistUrl: normalizeUrl(track.artistUrl),
            artistUri: cleanText(track.artistUri),
        };
    }

    function songMatches(blockedSong, currentTrack) {
        if (!blockedSong || !currentTrack) {
            return false;
        }

        if (hasSharedSongIdentity(blockedSong, currentTrack)) {
            return true;
        }

        if (normalizeText(blockedSong.title) !== normalizeText(currentTrack.title)) {
            return false;
        }

        const blockedArtists = splitArtistNames(blockedSong.artist).map(normalizeText);
        const currentArtists = splitArtistNames(currentTrack.artist).map(normalizeText);

        if (!blockedArtists.length || !currentArtists.length) {
            return true;
        }

        return blockedArtists.some((artist) => currentArtists.some((currentArtist) => (
            artist === currentArtist || artist.includes(currentArtist) || currentArtist.includes(artist)
        )));
    }

    function artistMatches(blockedArtist, currentTrack) {
        if (!blockedArtist || !currentTrack) {
            return false;
        }

        if (hasSharedArtistIdentity(blockedArtist, {
            name: splitArtistNames(currentTrack.artist)[0] || currentTrack.artist,
            artistUrl: currentTrack.artistUrl,
            artistUri: currentTrack.artistUri,
        })) {
            return true;
        }

        const blockedName = normalizeText(blockedArtist.name);
        const currentArtists = splitArtistNames(currentTrack.artist).map(normalizeText);
        const currentArtistText = normalizeText(currentTrack.artist);

        return Boolean(blockedName && (
            currentArtists.some((artist) => artist === blockedName || artist.includes(blockedName) || blockedName.includes(artist))
            || currentArtistText.includes(blockedName)
        ));
    }

    function addActivity(type, description) {
        config.activityLog.unshift({
            id: createId("log"),
            type,
            description,
            createdAt: new Date().toISOString(),
        });
        config.activityLog = config.activityLog.slice(0, MAX_LOG_ITEMS);
        saveConfig();
    }

    function blockSong(track, blockedBy) {
        const normalizedTrack = normalizeTrack(track);
        if (!normalizedTrack || (!normalizedTrack.title && !normalizedTrack.trackUri && !normalizedTrack.trackUrl)) {
            showNotification("Could not read song", true);
            return false;
        }

        const songItem = {
            id: createId("song"),
            title: normalizedTrack.title || normalizedTrack.trackUri || "Unknown song",
            artist: normalizedTrack.artist,
            trackUrl: normalizedTrack.trackUrl,
            trackUri: normalizedTrack.trackUri,
            blockedAt: new Date().toISOString(),
            blockedBy,
        };

        if (config.blockedSongs.some((item) => hasSharedSongIdentity(item, songItem))) {
            showNotification("Song already blocked");
            return false;
        }

        config.blockedSongs.push(songItem);
        addActivity("song-blocked", `Song blocked: ${songItem.title} - ${songItem.artist || "Unknown artist"}`);
        saveConfig();
        showNotification("Song blocked");
        renderPanel();
        skipIfCurrentTrackMatches(normalizedTrack);
        return true;
    }

    function blockArtist(trackOrArtist, blockedBy) {
        const artistItem = normalizeArtistCandidate(trackOrArtist, blockedBy);
        if (!artistItem || !artistItem.name) {
            showNotification("Could not read artist", true);
            return false;
        }

        if (config.blockedArtists.some((item) => hasSharedArtistIdentity(item, artistItem))) {
            showNotification("Artist already blocked");
            return false;
        }

        config.blockedArtists.push(artistItem);
        addActivity("artist-blocked", `Artist blocked: ${artistItem.name}`);
        saveConfig();
        showNotification("Artist blocked");
        renderPanel();
        skipIfCurrentTrackMatches(artistItem);
        return true;
    }

    function normalizeArtistCandidate(trackOrArtist, blockedBy) {
        if (!trackOrArtist || typeof trackOrArtist !== "object") {
            return null;
        }

        if (trackOrArtist.name && (trackOrArtist.artistUri || trackOrArtist.artistUrl || !trackOrArtist.title)) {
            return {
                id: createId("artist"),
                name: cleanText(trackOrArtist.name) || cleanText(trackOrArtist.artistUri) || cleanText(trackOrArtist.artistUrl),
                artistUrl: normalizeUrl(trackOrArtist.artistUrl),
                artistUri: cleanText(trackOrArtist.artistUri),
                blockedAt: new Date().toISOString(),
                blockedBy,
            };
        }

        const track = normalizeTrack(trackOrArtist);
        const artistName = splitArtistNames(track && track.artist)[0] || "";

        return {
            id: createId("artist"),
            name: artistName || cleanText(track && track.artistUri) || cleanText(track && track.artistUrl),
            artistUrl: track ? track.artistUrl : "",
            artistUri: track ? track.artistUri : "",
            blockedAt: new Date().toISOString(),
            blockedBy,
        };
    }

    function unblockSong(id) {
        const index = config.blockedSongs.findIndex((item) => item.id === id);
        if (index === -1) {
            return;
        }

        const [removedSong] = config.blockedSongs.splice(index, 1);
        addActivity("song-unblocked", `Song unblocked: ${removedSong.title}`);
        saveConfig();
        showNotification("Song unblocked");
        renderPanel();
    }

    function unblockArtist(id) {
        const index = config.blockedArtists.findIndex((item) => item.id === id);
        if (index === -1) {
            return;
        }

        const [removedArtist] = config.blockedArtists.splice(index, 1);
        addActivity("artist-unblocked", `Artist unblocked: ${removedArtist.name}`);
        saveConfig();
        showNotification("Artist unblocked");
        renderPanel();
    }

    function findBlockedSong(track) {
        const normalizedTrack = normalizeTrack(track);
        return normalizedTrack ? config.blockedSongs.find((item) => hasSharedSongIdentity(item, normalizedTrack) || songMatches(item, normalizedTrack)) : null;
    }

    function findBlockedArtist(trackOrArtist) {
        if (!trackOrArtist) {
            return null;
        }

        const candidate = trackOrArtist.name && !trackOrArtist.title
            ? trackOrArtist
            : {
                name: splitArtistNames(trackOrArtist.artist)[0] || trackOrArtist.artist,
                artistUri: trackOrArtist.artistUri,
                artistUrl: trackOrArtist.artistUrl,
            };

        return config.blockedArtists.find((item) => hasSharedArtistIdentity(item, candidate));
    }

    function evaluateAutoSkip() {
        const currentTrack = getCurrentTrack();
        if (!currentTrack) {
            return;
        }

        const matchedSong = config.settings.autoSkipBlockedSongs
            ? config.blockedSongs.find((item) => songMatches(item, currentTrack))
            : null;
        const matchedArtist = config.settings.autoSkipBlockedArtists
            ? config.blockedArtists.find((item) => artistMatches(item, currentTrack))
            : null;

        if (!matchedSong && !matchedArtist) {
            return;
        }

        const currentKey = getSongKey(currentTrack);
        const now = Date.now();
        if (currentKey === lastAutoSkipKey && now - lastAutoSkipAt < AUTO_SKIP_COOLDOWN_MS) {
            return;
        }
        if (now - lastGlobalSkipAt < GLOBAL_SKIP_GAP_MS) {
            return;
        }

        scheduleBlockedSkip();
        lastAutoSkipKey = currentKey;
        lastAutoSkipAt = now;
        lastGlobalSkipAt = now;
    }

    function skipIfCurrentTrackMatches(blockedTarget) {
        const currentTrack = getCurrentTrack();
        if (!currentTrack) {
            skipNext();
            return;
        }

        const shouldSkip = songMatches(blockedTarget, currentTrack)
            || artistMatches(blockedTarget, currentTrack)
            || (blockedTarget.trackUri && currentTrack.trackUri && blockedTarget.trackUri === currentTrack.trackUri)
            || (blockedTarget.artistUri && currentTrack.artistUri && blockedTarget.artistUri === currentTrack.artistUri);

        if (shouldSkip) {
            lastAutoSkipKey = "";
            lastAutoSkipAt = 0;
            scheduleBlockedSkip();
            return;
        }

        setTimeout(evaluateAutoSkip, 200);
    }

    function scheduleBlockedSkip() {
        hideContextPopover();
        skipNext();
    }

    function skipNext() {
        try {
            hideContextPopover();
            const playerApi = Spicetify.Platform && Spicetify.Platform.PlayerAPI;
            if (playerApi && typeof playerApi.skipToNext === "function") {
                playerApi.skipToNext();
                schedulePostSkipCleanup();
                return;
            }
            if (playerApi && typeof playerApi.next === "function") {
                playerApi.next();
                schedulePostSkipCleanup();
                return;
            }
            if (typeof Spicetify.Player.next === "function") {
                Spicetify.Player.next();
                schedulePostSkipCleanup();
                return;
            }
            if (typeof Spicetify.Player.skipToNext === "function") {
                Spicetify.Player.skipToNext();
                schedulePostSkipCleanup();
                return;
            }
            if (typeof Spicetify.Player.skipForward === "function") {
                Spicetify.Player.skipForward();
                schedulePostSkipCleanup();
                return;
            }
            const nextButton = Array.from(document.querySelectorAll('button[data-testid="control-button-skip-forward"], button[aria-label*="Next" i], button[aria-label*="Skip" i], button[title*="Next" i], [data-testid="control-button-skip-forward"]'))
                .map((element) => element.closest("button") || element)
                .find((element) => isClickableElement(element));
            if (nextButton) {
                ["pointerdown", "mousedown", "mouseup", "click"].forEach((eventName) => {
                    nextButton.dispatchEvent(new MouseEvent(eventName, { bubbles: true, cancelable: true, view: window }));
                });
                if (typeof nextButton.click === "function") {
                    nextButton.click();
                }
                schedulePostSkipCleanup();
            }
        } catch (_error) {
            showNotification("Skip failed", true);
        }
    }

    function schedulePostSkipCleanup() {
        [80, 250, 700, 1200].forEach((delay) => {
            setTimeout(() => {
                hideContextPopover();
            }, delay);
        });
        [650, 1200, 1900].forEach((delay) => {
            setTimeout(evaluateAutoSkip, delay);
        });
    }

    function isClickableElement(element) {
        if (!element || element.disabled || element.getAttribute("aria-disabled") === "true") {
            return false;
        }
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 0
            && rect.height > 0
            && style.visibility !== "hidden"
            && style.display !== "none"
            && style.pointerEvents !== "none";
    }

    function showNotification(message, isError) {
        if (typeof Spicetify.showNotification === "function") {
            Spicetify.showNotification(message, Boolean(isError));
        }
    }

    function setupPlayerListener() {
        if (typeof Spicetify.Player.addEventListener === "function") {
            Spicetify.Player.addEventListener("songchange", () => {
                resetSkipCooldown();
                evaluateAutoSkip();
            });
            Spicetify.Player.addEventListener("onplaypause", () => {
                evaluateAutoSkip();
            });
        }

        setupPlaybackControlGuards();
        setInterval(evaluateAutoSkip, 2000);
        evaluateAutoSkip();
    }

    function setupPlaybackControlGuards() {
        document.addEventListener("pointerdown", (event) => {
            const button = event.target.closest?.("button");
            if (!button || !isPreviousButton(button)) {
                return;
            }
            resetSkipCooldown();
            [0, 30, 80, 180, 360].forEach((delay) => setTimeout(evaluateAutoSkip, delay));
        }, true);
    }

    function isPreviousButton(button) {
        const text = `${button.getAttribute("aria-label") || ""} ${button.getAttribute("title") || ""} ${button.dataset?.testid || ""}`;
        return /previous|skip back|skip-back|control-button-skip-back/i.test(text);
    }

    function resetSkipCooldown() {
        lastAutoSkipKey = "";
        lastAutoSkipAt = 0;
    }

    function getTrackFromUri(uri) {
        const currentTrack = getCurrentTrack();
        if (currentTrack && currentTrack.trackUri === uri) {
            return currentTrack;
        }

        return normalizeTrack({
            title: "",
            artist: "",
            trackUri: uri,
            trackUrl: getTrackUrl(uri),
            artistUri: "",
            artistUrl: "",
        });
    }

    function getArtistFromUri(uri) {
        const currentTrack = getCurrentTrack();
        if (currentTrack && currentTrack.artistUri === uri) {
            return {
                name: splitArtistNames(currentTrack.artist)[0] || currentTrack.artist,
                artistUri: currentTrack.artistUri,
                artistUrl: currentTrack.artistUrl,
            };
        }

        return {
            name: uri,
            artistUri: uri,
            artistUrl: getArtistUrl(uri),
        };
    }

    function getContextTrack(uris) {
        const uri = Array.isArray(uris) ? uris[0] : "";
        if (getUriType(uri) === "track") {
            return getTrackFromUri(uri);
        }
        return getCurrentTrack();
    }

    function setupContextMenu() {
        setupDomContextMenuFallback();
        setupProfileMenuSettings();
        // Spicetify's ContextMenu API chooses its own placement. The DOM fallback below
        // is intentionally used alone so the blocker appears only below the main Share row.
    }

    function setupDomContextMenuFallback() {
        document.addEventListener("contextmenu", (event) => {
            lastContextTrack = extractTrackFromElement(event.target);
            if (!lastContextTrack) {
                hideContextPopover();
                return;
            }

            lastContextPoint = { x: event.clientX, y: event.clientY };
            [80, 180, 350, 700].forEach((delay) => {
                setTimeout(() => injectDomContextMenuItems(lastContextTrack, delay >= 350), delay);
            });
        }, true);

        document.addEventListener("pointerdown", (event) => {
            if (event.button !== 0 || !contextPopover || contextPopover.contains(event.target)) {
                return;
            }
            hideContextPopover();
        }, true);

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                hideContextPopover();
            }
        }, true);

        // Avoid observing the whole Spotify DOM here. The context menu area changes very
        // frequently and full-page scans can make the desktop client unresponsive.
    }

    function setupProfileMenuSettings() {
        let queued = false;
        const observer = new MutationObserver(() => {
            if (queued) {
                return;
            }
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                injectProfileMenuSettings();
            });
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    function injectProfileMenuSettings() {
        const menu = findProfileMenu();
        if (!menu || menu.querySelector("[data-sct-profile-settings]")) {
            return;
        }

        const settingsButton = createProfileMenuButton("Spotify Control Toolkit Settings", "toolkit", () => {
            panelOpen = true;
            renderPanel();
            closeContextMenu();
        });

        const geniusItem = Array.from(menu.querySelectorAll("*")).find((element) => cleanText(element.textContent) === "Genius Annotations");
        const geniusRow = geniusItem ? geniusItem.closest('[role="menuitem"], li, button, a, div') : null;
        if (geniusRow && geniusRow.parentElement === menu) {
            geniusRow.insertAdjacentElement("beforebegin", settingsButton);
            return;
        }

        const separator = createContextSeparator();
        separator.dataset.sctProfileSettings = "separator";
        menu.appendChild(separator);
        menu.appendChild(settingsButton);
    }

    function findProfileMenu() {
        return Array.from(document.querySelectorAll('[role="menu"]')).reverse().find((menu) => {
            const rect = menu.getBoundingClientRect();
            const text = cleanText(menu.textContent);
            return rect.width > 0
                && rect.height > 0
                && /settings/i.test(text)
                && /log out/i.test(text)
                && !menu.closest(`#${ROOT_ID}`);
        }) || null;
    }

    function createProfileMenuButton(label, iconName, onClick) {
        const button = createDomContextButton(label, onClick);
        button.dataset.sctProfileSettings = "true";
        alignProfileMenuRow(button);
        button.prepend(createMenuIcon(iconName));
        return button;
    }

    function alignProfileMenuRow(row) {
        row.style.display = "grid";
        row.style.gridTemplateColumns = "22px 1fr auto";
        row.style.alignItems = "center";
        row.style.columnGap = "14px";
    }

    function createMenuIcon(name) {
        const icon = document.createElement("span");
        icon.className = "sct-menu-icon";
        icon.setAttribute("aria-hidden", "true");

        icon.innerHTML = `
            <svg viewBox="0 0 24 24" focusable="false">
                <path d="M12 3v3"></path>
                <path d="M12 18v3"></path>
                <path d="M4.8 7.2l2.1 2.1"></path>
                <path d="M17.1 16.7l2.1 2.1"></path>
                <path d="M3 12h3"></path>
                <path d="M18 12h3"></path>
                <path d="M4.8 16.8l2.1-2.1"></path>
                <path d="M17.1 7.3l2.1-2.1"></path>
                <circle cx="12" cy="12" r="3.5"></circle>
            </svg>
        `;

        return icon;
    }

    function extractTrackFromElement(startElement) {
        if (!startElement || startElement.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }

        const root = startElement.closest('[data-testid="tracklist-row"], [role="row"], [aria-rowindex], li, a[href*="/track/"], a[href*="/artist/"]');
        if (!root) {
            return null;
        }

        const trackAnchor = root.matches && root.matches('a[href*="/track/"]') ? root : root.querySelector && root.querySelector('a[href*="/track/"]');
        const artistAnchor = root.matches && root.matches('a[href*="/artist/"]') ? root : root.querySelector && root.querySelector('a[href*="/artist/"]');
        const titleElement = trackAnchor || root.querySelector?.('[data-testid="internal-track-link"], [dir="auto"]');
        const title = cleanText(titleElement && titleElement.textContent);
        let artistName = cleanText(artistAnchor && artistAnchor.textContent);
        if (!artistName) {
            const textCandidates = Array.from(root.querySelectorAll('[dir="auto"], span, a'))
                .map((element) => cleanText(element.textContent))
                .filter((text) => text && normalizeText(text) !== normalizeText(title));
            artistName = textCandidates.find((text) => !/^\d+$|^\d+:\d+$/i.test(text)) || "";
        }

        if (trackAnchor || title) {
            return normalizeTrack({
                title,
                artist: artistName,
                trackUri: getUriFromUrl(trackAnchor && trackAnchor.href, "track"),
                trackUrl: trackAnchor ? trackAnchor.href : "",
                artistUri: getUriFromUrl(artistAnchor && artistAnchor.href, "artist"),
                artistUrl: artistAnchor ? artistAnchor.href : "",
            });
        }

        if (artistAnchor) {
            return normalizeTrack({
                title: "",
                artist: artistName,
                trackUri: "",
                trackUrl: "",
                artistUri: getUriFromUrl(artistAnchor.href, "artist"),
                artistUrl: artistAnchor.href,
            });
        }

        return null;
    }

    function getUriFromUrl(url, type) {
        const normalizedUrl = normalizeUrl(url);
        const match = normalizedUrl.match(new RegExp(`/${type}/([A-Za-z0-9]+)`));
        return match ? `spotify:${type}:${match[1]}` : "";
    }

    function injectDomContextMenuItems(track, allowFallbackPosition) {
        renderContextPopover(track, findSpotifyMenuRect(), allowFallbackPosition);
    }

    function renderContextPopover(track, menuRect, allowFallbackPosition) {
        if (!menuRect && !allowFallbackPosition) {
            return;
        }

        hideContextPopover();

        const blockedSong = findBlockedSong(track);
        const blockedArtist = findBlockedArtist(track);

        const popover = document.createElement("div");
        popover.className = "sct-context-popover";
        popover.dataset.sctContextPopover = "true";
        const songButton = createDomContextButton(blockedSong ? "\uD83D\uDD13 Unblock this song" : "\uD83D\uDEAB Block this song", () => {
            if (blockedSong) {
                unblockSong(blockedSong.id);
            } else {
                blockSong(track, BLOCKED_BY.RIGHT_CLICK);
            }
            closeContextMenu();
        });
        const artistButton = createDomContextButton(blockedArtist ? "\uD83D\uDD13 Unblock this artist" : "\uD83D\uDEAB Block this artist", () => {
            if (blockedArtist) {
                unblockArtist(blockedArtist.id);
            } else {
                blockArtist(track, BLOCKED_BY.RIGHT_CLICK);
            }
            closeContextMenu();
        });

        popover.appendChild(songButton);
        popover.appendChild(artistButton);
        document.body.appendChild(popover);
        contextPopover = popover;
        positionContextPopover(popover, menuRect);
    }

    function positionContextPopover(popover, menuRect) {
        const width = 250;
        const estimatedHeight = 84;

        let left = menuRect ? menuRect.right + 8 : lastContextPoint.x + 12;
        if (left + width > window.innerWidth - 8 && menuRect) {
            left = menuRect.left - width - 8;
        }
        left = Math.min(Math.max(8, left), window.innerWidth - width - 8);

        let top = menuRect ? menuRect.top : lastContextPoint.y + 12;
        if (top + estimatedHeight > window.innerHeight - 8) {
            top = Math.max(8, window.innerHeight - estimatedHeight - 8);
        }

        popover.style.left = `${left}px`;
        popover.style.top = `${top}px`;
        popover.style.width = `${width}px`;
    }

    function hideContextPopover() {
        if (contextPopover) {
            contextPopover.remove();
            contextPopover = null;
        }
    }

    function findSpotifyMenuRect() {
        const menus = Array.from(document.querySelectorAll('[role="menu"]'))
            .map((menu) => ({ menu, rect: menu.getBoundingClientRect(), text: cleanText(menu.textContent) }))
            .filter((item) => item.rect.width > 160
                && item.rect.height > 220
                && item.rect.left >= 0
                && item.rect.top >= 0
                && !item.menu.closest(`#${ROOT_ID}`)
                && item.text.includes("Copy Text")
                && item.text.includes("Share"));

        if (!menus.length) {
            return null;
        }

        menus.sort((first, second) => {
            const firstDistance = Math.abs(first.rect.left - lastContextPoint.x) + Math.abs(first.rect.top - lastContextPoint.y);
            const secondDistance = Math.abs(second.rect.left - lastContextPoint.x) + Math.abs(second.rect.top - lastContextPoint.y);
            return firstDistance - secondDistance;
        });

        return menus[0].rect;
    }

    function findDirectMenuRow(menu, label) {
        const normalizedLabel = normalizeText(label);
        return Array.from(menu.querySelectorAll('[role="menuitem"], button, [tabindex], div')).find((element) => {
            const owningMenu = element.closest('[role="menu"]');
            const rowText = getDirectMenuRowText(element);
            return owningMenu === menu
                && (rowText === normalizedLabel || rowText.startsWith(`${normalizedLabel} `));
        }) || null;
    }

    function getDirectMenuRowText(row) {
        const clone = row.cloneNode(true);
        clone.querySelectorAll('[role="menu"], [data-sct-context-item]').forEach((element) => element.remove());
        return normalizeText(clone.textContent);
    }

    function findTrackContextMenu() {
        const menus = Array.from(document.querySelectorAll('[role="menu"]')).filter((menu) => {
            const rect = menu.getBoundingClientRect();
            const text = cleanText(menu.textContent);
            return rect.width > 0
                && rect.height > 0
                && !menu.closest(`#${ROOT_ID}`)
                && isMainTrackMenu(menu)
                && !/settings|log out|profile|account|your updates|experimental features/i.test(text)
                && !/copy link to|embed track/i.test(text);
        });

        return menus.sort((firstMenu, secondMenu) => {
            const firstRect = firstMenu.getBoundingClientRect();
            const secondRect = secondMenu.getBoundingClientRect();
            return (secondRect.width * secondRect.height) - (firstRect.width * firstRect.height);
        })[0] || null;
    }

    function isMainTrackMenu(menu) {
        const menuText = normalizeText(menu.textContent);
        return (menuText.includes("copy text") || menuText.includes("copy song"))
            && menuText.includes("go to artist")
            && menuText.includes("go to album")
            && menuText.includes("view credits")
            && menuText.includes("share");
    }

    function createContextSeparator() {
        const separator = document.createElement("div");
        separator.dataset.sctContextItem = "separator";
        separator.className = "sct-context-separator";
        separator.setAttribute("role", "separator");
        return separator;
    }

    function createDomContextButton(label, onClick) {
        const button = document.createElement("div");
        button.dataset.sctContextItem = "true";
        button.className = "sct-context-menu-item";
        button.setAttribute("role", "menuitem");
        button.tabIndex = 0;
        button.textContent = label;
        button.addEventListener("pointerdown", stopContextEvent, true);
        button.addEventListener("mousedown", stopContextEvent, true);
        button.addEventListener("mouseup", stopContextEvent, true);
        button.addEventListener("click", (event) => {
            stopContextEvent(event);
            onClick();
        }, true);
        button.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                stopContextEvent(event);
                onClick();
            }
        }, true);
        return button;
    }

    function stopContextEvent(event) {
        event.preventDefault();
        event.stopPropagation();
    }

    function closeContextMenu() {
        hideContextPopover();
        closeSpotifyMenuOnly();
    }

    function closeSpotifyMenuOnly() {
        document.dispatchEvent(new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            keyCode: 27,
            which: 27,
            bubbles: true,
        }));
    }

    function setupTopbarButton() {
        // Settings are injected into the profile menu to avoid header overlap.
    }

    function createFallbackButton() {
        if (document.querySelector(`#${ROOT_ID} .sct-floating-button`)) {
            return;
        }

        const root = getOrCreateRoot();
        const button = document.createElement("button");
        button.type = "button";
        button.className = "sct-floating-button";
        button.textContent = APP_NAME;
        button.addEventListener("click", () => {
            panelOpen = !panelOpen;
            renderPanel();
        });
        root.appendChild(button);
    }

    function getOrCreateRoot() {
        let root = document.getElementById(ROOT_ID);
        if (!root) {
            root = document.createElement("div");
            root.id = ROOT_ID;
            document.body.appendChild(root);
        }
        return root;
    }

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) {
            return;
        }

        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
            #${ROOT_ID}, #${ROOT_ID} * {
                box-sizing: border-box;
                font-family: Inter, CircularSp, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            }

            .sct-floating-button {
                display: none;
                position: fixed;
                top: 8px;
                right: 360px;
                z-index: 2147483647;
                border: 0;
                border-radius: 999px;
                background: #1ed760;
                color: #07120a;
                font-size: 13px;
                font-weight: 600;
                padding: 10px 16px;
                cursor: pointer;
                box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
                pointer-events: auto;
            }

            .sct-context-separator {
                height: 1px;
                margin: 4px 8px;
                background: rgba(255, 255, 255, 0.12);
            }

            .sct-context-menu-item {
                width: 100%;
                min-height: 38px;
                display: flex;
                align-items: center;
                gap: 14px;
                border: 0;
                background: transparent;
                color: #ffffff;
                text-align: left;
                padding: 10px 14px;
                font-size: 14px;
                cursor: pointer;
            }

            .sct-context-menu-item:hover {
                background: rgba(255, 255, 255, 0.1);
            }

            .sct-menu-icon {
                width: 18px;
                height: 18px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 18px;
                color: #b3b3b3;
            }

            .sct-menu-icon svg {
                width: 18px;
                height: 18px;
                fill: none;
                stroke: currentColor;
                stroke-width: 1.8;
                stroke-linecap: round;
                stroke-linejoin: round;
            }

            .sct-context-popover {
                position: fixed;
                z-index: 2147483647;
                padding: 4px;
                border-radius: 6px;
                background: #282828;
                color: #ffffff;
                box-shadow: 0 16px 40px rgba(0, 0, 0, 0.48);
                pointer-events: auto;
            }

            .sct-context-popover .sct-context-menu-item {
                border-radius: 4px;
            }

            .sct-panel {
                position: fixed;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                z-index: 99999;
                width: min(860px, calc(100vw - 40px));
                max-height: min(820px, calc(100vh - 70px));
                overflow: hidden;
                display: none;
                flex-direction: column;
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 16px;
                background: #121212;
                color: #f5f5f5;
                box-shadow: 0 24px 72px rgba(0, 0, 0, 0.56);
            }

            .sct-panel.sct-open {
                display: flex;
            }

            .sct-panel-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 16px 18px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                background: #181818;
            }

            .sct-panel-header h2 {
                margin: 0;
                color: #ffffff;
                font-size: 18px;
            }

            .sct-panel-close {
                width: 34px;
                height: 34px;
                border: 0;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.08);
                color: #ffffff;
                cursor: pointer;
                font-size: 20px;
            }

            .sct-panel-body {
                overflow: auto;
                padding: 14px;
            }

            .sct-section {
                margin-bottom: 12px;
                border-radius: 12px;
                background: #181818;
                border: 1px solid rgba(255, 255, 255, 0.07);
                padding: 14px;
            }

            .sct-section h3 {
                margin: 0 0 12px;
                font-size: 15px;
                color: #ffffff;
            }

            .sct-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                margin: 10px 0;
                color: #e8e8e8;
                font-size: 13px;
            }

            .sct-actions {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 8px;
                margin-top: 12px;
            }

            .sct-button,
            .sct-secondary-button,
            .sct-danger-button {
                border: 0;
                border-radius: 999px;
                padding: 9px 12px;
                font-size: 13px;
                font-weight: 500;
                cursor: pointer;
                text-align: center;
            }

            .sct-button {
                background: #1ed760;
                color: #061108;
            }

            .sct-secondary-button {
                background: rgba(255, 255, 255, 0.1);
                color: #ffffff;
            }

            .sct-danger-button {
                background: #b91c1c;
                color: #ffffff;
            }

            .sct-kofi-button {
                display: block;
                width: fit-content;
                max-width: 100%;
                line-height: 0;
                margin: 0 auto;
            }

            .sct-kofi-button img {
                display: block;
                height: 36px;
                max-width: 100%;
            }

            .sct-list {
                max-height: 230px;
                overflow: auto;
                display: grid;
                gap: 6px;
            }

            .sct-list-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 10px 12px;
                border-radius: 10px;
                background: rgba(255, 255, 255, 0.055);
                color: #f1f1f1;
            }

            .sct-item-title {
                font-size: 13px;
                font-weight: 700;
                color: #ffffff;
                overflow-wrap: anywhere;
            }

            .sct-item-meta {
                margin-top: 4px;
                color: #b8b8b8;
                font-size: 12px;
                line-height: 1.45;
                overflow-wrap: anywhere;
            }

            .sct-icon-button {
                width: 30px;
                height: 30px;
                flex: 0 0 auto;
                border: 0;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.1);
                color: #ffffff;
                cursor: pointer;
                font-size: 18px;
                line-height: 1;
            }

            .sct-empty {
                color: #b8b8b8;
                font-size: 13px;
                margin: 0;
            }

            .sct-toggle {
                width: 42px;
                height: 24px;
                accent-color: #1ed760;
            }

            .sct-textarea {
                width: 100%;
                min-height: 96px;
                resize: vertical;
                border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: #0f0f0f;
                color: #ffffff;
                padding: 10px;
                font-size: 12px;
            }

            .sct-radio-row {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                margin: 10px 0;
                font-size: 13px;
                color: #d8d8d8;
            }

            .sct-coming-soon {
                display: inline-flex;
                border-radius: 999px;
                padding: 3px 8px;
                background: rgba(30, 215, 96, 0.14);
                color: #1ed760;
                font-size: 11px;
                font-weight: 700;
            }

            .sct-disabled-control {
                opacity: 0.58;
            }

            @media (max-width: 560px) {
                .sct-panel {
                    width: calc(100vw - 16px);
                    max-height: calc(100vh - 88px);
                }

                .sct-actions {
                    grid-template-columns: 1fr;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function createPanelRoot() {
        const root = getOrCreateRoot();
        if (document.getElementById(PANEL_ID)) {
            return;
        }

        const panel = document.createElement("section");
        panel.id = PANEL_ID;
        panel.className = "sct-panel";
        panel.setAttribute("aria-label", `${APP_NAME} settings`);
        root.appendChild(panel);

        root.addEventListener("click", handleRootClick);
        root.addEventListener("change", handleRootChange);
        renderPanel();
    }

    function handleRootClick(event) {
        const actionElement = event.target.closest("[data-sct-action]");
        if (!actionElement) {
            return;
        }

        const action = actionElement.dataset.sctAction;
        const id = actionElement.dataset.sctId;

        if (action === "close-panel") {
            panelOpen = false;
            renderPanel();
        } else if (action === "block-current-song") {
            blockSong(getCurrentTrack(), BLOCKED_BY.CURRENTLY_PLAYING);
        } else if (action === "block-current-artist") {
            blockArtist(getCurrentTrack(), BLOCKED_BY.CURRENTLY_PLAYING);
        } else if (action === "unblock-song") {
            unblockSong(id);
        } else if (action === "unblock-artist") {
            unblockArtist(id);
        } else if (action === "save-settings") {
            saveConfig();
            showSavedButtonFeedback(actionElement);
            showNotification("Settings saved");
        } else if (action === "export-config") {
            exportConfig();
        } else if (action === "import-config") {
            importConfigFromPanel();
        } else if (action === "reset-settings") {
            resetSettings();
        } else if (action === "clear-log") {
            clearActivityLog();
        }
    }

    function handleRootChange(event) {
        const setting = event.target.dataset.sctSetting;
        if (!setting) {
            return;
        }

        if (setting === "autoSkipBlockedSongs") {
            config.settings.autoSkipBlockedSongs = Boolean(event.target.checked);
        } else if (setting === "autoSkipBlockedArtists") {
            config.settings.autoSkipBlockedArtists = Boolean(event.target.checked);
        }

        saveConfig();
        renderPanel();
    }

    function showSavedButtonFeedback(button) {
        const originalText = button.textContent;
        button.textContent = "Settings saved";
        button.disabled = true;
        setTimeout(() => {
            if (!button.isConnected) {
                return;
            }
            button.textContent = originalText;
            button.disabled = false;
        }, 1400);
    }

    function renderPanel() {
        const panel = document.getElementById(PANEL_ID);
        if (!panel) {
            return;
        }

        panel.classList.toggle("sct-open", panelOpen);
        panel.innerHTML = `
            <div class="sct-panel-header">
                <h2>${APP_NAME}</h2>
                <button class="sct-panel-close" type="button" data-sct-action="close-panel" aria-label="Close settings">&times;</button>
            </div>
            <div class="sct-panel-body">
                ${renderKofiSection()}
                ${renderBlockerSection()}
                ${renderBlockedSongsSection()}
                ${renderBlockedArtistsSection()}
                ${renderActivityLogSection()}
                ${renderCleanerSection()}
                ${renderBlockedPodcastsSection()}
                ${renderHiddenCleanerItemsSection()}
                ${renderImportExportSection()}
            </div>
        `;
    }

    function renderKofiSection() {
        return `
            <section class="sct-section">
                <a class="sct-kofi-button" href="https://ko-fi.com/N4N0XO52O" target="_blank" rel="noopener noreferrer">
                    <img height="36" style="border:0px;height:36px;" src="https://storage.ko-fi.com/cdn/kofi6.png?v=6" border="0" alt="Buy Me a Coffee at ko-fi.com">
                </a>
            </section>
        `;
    }

    function renderBlockerSection() {
        return `
            <section class="sct-section">
                <h3>Song / Artist Blocker</h3>
                <label class="sct-row">
                    <span>Auto-skip blocked songs</span>
                    <input class="sct-toggle" type="checkbox" data-sct-setting="autoSkipBlockedSongs" ${config.settings.autoSkipBlockedSongs ? "checked" : ""}>
                </label>
                <label class="sct-row">
                    <span>Auto-skip blocked artists</span>
                    <input class="sct-toggle" type="checkbox" data-sct-setting="autoSkipBlockedArtists" ${config.settings.autoSkipBlockedArtists ? "checked" : ""}>
                </label>
                <div class="sct-actions">
                    <button class="sct-secondary-button" type="button" data-sct-action="block-current-song">Block currently playing song</button>
                    <button class="sct-secondary-button" type="button" data-sct-action="block-current-artist">Block currently playing artist</button>
                </div>
            </section>
        `;
    }

    function renderBlockedSongsSection() {
        const listContent = config.blockedSongs.length
            ? config.blockedSongs.map((song) => `
                <article class="sct-list-item">
                    <div>
                        <div class="sct-item-title">${escapeHtml(song.artist || "Unknown artist")} - ${escapeHtml(song.title || song.trackUri || "Unknown song")}</div>
                    </div>
                    <button class="sct-icon-button" type="button" data-sct-action="unblock-song" data-sct-id="${escapeHtml(song.id)}" aria-label="Remove / Unblock song" title="Remove / Unblock">&times;</button>
                </article>
            `).join("")
            : `<p class="sct-empty">No blocked songs yet.</p>`;

        return `
            <section class="sct-section">
                <h3>Blocked Songs</h3>
                <div class="sct-list">${listContent}</div>
            </section>
        `;
    }

    function renderBlockedArtistsSection() {
        const listContent = config.blockedArtists.length
            ? config.blockedArtists.map((artist) => `
                <article class="sct-list-item">
                    <div>
                        <div class="sct-item-title">${escapeHtml(artist.name || artist.artistUri || "Unknown artist")}</div>
                    </div>
                    <button class="sct-icon-button" type="button" data-sct-action="unblock-artist" data-sct-id="${escapeHtml(artist.id)}" aria-label="Remove / Unblock artist" title="Remove / Unblock">&times;</button>
                </article>
            `).join("")
            : `<p class="sct-empty">No blocked artists yet.</p>`;

        return `
            <section class="sct-section">
                <h3>Blocked Artists</h3>
                <div class="sct-list">${listContent}</div>
            </section>
        `;
    }

    function renderActivityLogSection() {
        const listContent = config.activityLog.length
            ? config.activityLog.map((entry) => `
                <article class="sct-list-item">
                    <div>
                        <div class="sct-item-title">${escapeHtml(entry.description)}</div>
                        <div class="sct-item-meta">${escapeHtml(formatDate(entry.createdAt))}</div>
                    </div>
                </article>
            `).join("")
            : `<p class="sct-empty">No activity yet.</p>`;

        return `
            <section class="sct-section">
                <h3>Activity Log</h3>
                <div class="sct-list">${listContent}</div>
                <div class="sct-actions">
                    <button class="sct-secondary-button" type="button" data-sct-action="clear-log">Clear Activity Log</button>
                </div>
            </section>
        `;
    }

    function renderCleanerSection() {
        const cleaner = config.settings.cleaner;
        return `
            <section class="sct-section sct-disabled-control">
                <h3>Cleaner <span class="sct-coming-soon">Coming soon</span></h3>
                ${renderDisabledToggle("Hide Podcasts", cleaner.hidePodcasts)}
                ${renderDisabledToggle("Hide Audiobooks", cleaner.hideAudiobooks)}
                ${renderDisabledToggle("Hide Suggested Cards", cleaner.hideSuggestedCards)}
                ${renderDisabledToggle("Hide Jump Back In", cleaner.hideJumpBackIn)}
                ${renderDisabledToggle("Enable Keyword Filters", cleaner.enableKeywordFilters)}
                ${renderDisabledToggle("Keep Cleaner history", cleaner.keepCleanerHistory)}
                <textarea class="sct-textarea" disabled placeholder="politics&#10;kids&#10;Joe Rogan"></textarea>
            </section>
        `;
    }

    function renderDisabledToggle(label, checked) {
        return `
            <label class="sct-row">
                <span>${escapeHtml(label)}</span>
                <input class="sct-toggle" type="checkbox" disabled ${checked ? "checked" : ""}>
            </label>
        `;
    }

    function renderBlockedPodcastsSection() {
        return `
            <section class="sct-section sct-disabled-control">
                <h3>Blocked Podcasts <span class="sct-coming-soon">Coming soon</span></h3>
                <p class="sct-empty">No blocked podcasts yet.</p>
            </section>
        `;
    }

    function renderHiddenCleanerItemsSection() {
        return `
            <section class="sct-section sct-disabled-control">
                <h3>Hidden Cleaner Items <span class="sct-coming-soon">Coming soon</span></h3>
                <p class="sct-empty">Cleaner is coming soon.</p>
            </section>
        `;
    }

    function renderImportExportSection() {
        return `
            <section class="sct-section">
                <h3>Config</h3>
                <textarea class="sct-textarea" data-sct-import-text placeholder="Paste config JSON here"></textarea>
                <div class="sct-radio-row">
                    <label><input type="radio" name="sct-import-mode" value="merge" checked> Merge with current settings</label>
                    <label><input type="radio" name="sct-import-mode" value="replace"> Replace current settings</label>
                </div>
                <div class="sct-actions">
                    <button class="sct-button" type="button" data-sct-action="import-config">Import config</button>
                    <button class="sct-secondary-button" type="button" data-sct-action="export-config">Export config</button>
                    <button class="sct-danger-button" type="button" data-sct-action="reset-settings">Reset settings</button>
                    <button class="sct-button" type="button" data-sct-action="save-settings">Save settings</button>
                </div>
            </section>
        `;
    }

    function formatDate(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
    }

    function exportConfig() {
        addActivity("settings-exported", "Settings exported");
        const json = JSON.stringify(config, null, 2);
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "spotify-control-toolkit-config.json";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showNotification("Export successful");
        renderPanel();
    }

    function importConfigFromPanel() {
        const textarea = document.querySelector("[data-sct-import-text]");
        const modeElement = document.querySelector('input[name="sct-import-mode"]:checked');
        const mode = modeElement ? modeElement.value : "merge";
        const rawValue = textarea ? textarea.value : "";

        try {
            const importedConfig = normalizeConfig(JSON.parse(rawValue));
            config = mode === "replace" ? importedConfig : mergeConfigs(config, importedConfig);
            addActivity("settings-imported", "Settings imported");
            saveConfig();
            showNotification("Import successful");
            renderPanel();
        } catch (_error) {
            showNotification("Import failed", true);
        }
    }

    function mergeConfigs(currentConfig, importedConfig) {
        return normalizeConfig({
            ...currentConfig,
            settings: {
                ...currentConfig.settings,
                ...importedConfig.settings,
                cleaner: {
                    ...currentConfig.settings.cleaner,
                    ...importedConfig.settings.cleaner,
                },
            },
            blockedSongs: dedupeSongs([...currentConfig.blockedSongs, ...importedConfig.blockedSongs]),
            blockedArtists: dedupeArtists([...currentConfig.blockedArtists, ...importedConfig.blockedArtists]),
            blockedPodcasts: mergePlaceholderList(currentConfig.blockedPodcasts, importedConfig.blockedPodcasts),
            hiddenCleanerItems: mergePlaceholderList(currentConfig.hiddenCleanerItems, importedConfig.hiddenCleanerItems),
            activityLog: normalizeActivityLog([...currentConfig.activityLog, ...importedConfig.activityLog]),
        });
    }

    function mergePlaceholderList(currentItems, importedItems) {
        const seen = new Set();
        return [...currentItems, ...importedItems].filter((item) => {
            const key = JSON.stringify(item);
            if (seen.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        });
    }

    function resetSettings() {
        if (!window.confirm("Reset all Spotify Control Toolkit settings?")) {
            return;
        }

        config = createDefaultConfig();
        addActivity("settings-reset", "Settings reset");
        saveConfig();
        showNotification("Settings reset");
        renderPanel();
    }

    function clearActivityLog() {
        if (!window.confirm("Clear Activity Log?")) {
            return;
        }

        config.activityLog = [];
        saveConfig();
        renderPanel();
    }

    function initialize() {
        config = loadConfig();
        injectStyles();
        createPanelRoot();
        setupTopbarButton();
        setupContextMenu();
        setupPlayerListener();
        showNotification(`${APP_NAME} loaded`);
    }

    waitForSpicetify();
})();
