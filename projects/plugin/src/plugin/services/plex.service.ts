import { Injectable } from '@angular/core';
import { Episode, Movie, Show, WakoHttpRequestService, WakoSettingsService } from '@wako-app/mobile-sdk';
import { lastValueFrom } from 'rxjs';

export const SETTINGS_CATEGORY = 'plex_addon_settings';
const PRODUCT = 'wako Plex';
const PLEX_TV = 'https://plex.tv/api/v2';

export interface PlexConnection {
  uri: string;
  local: boolean;
  relay: boolean;
}

export interface PlexServer {
  name: string;
  clientIdentifier: string;
  accessToken: string;
  connections: PlexConnection[];
}

export interface PlexSettings {
  clientId: string;
  userToken?: string;
  username?: string;
  server?: PlexServer;
  preferredUri?: string;
}

export interface PlexPin {
  id: number;
  code: string;
}

export interface PlexMediaVersion {
  mediaIndex: number;
  partKey: string;
  label: string;
}

export interface PlexMatch {
  ratingKey: string;
  title: string;
  viewOffset: number;
  versions: PlexMediaVersion[];
}

interface PlexSection {
  key: string;
  type: 'movie' | 'show' | string;
}

interface PlexMetadata {
  ratingKey: string;
  title: string;
  originalTitle?: string;
  year?: number;
  index?: number;
  parentIndex?: number;
  viewOffset?: number;
  Guid?: { id: string }[];
  Media?: {
    videoResolution?: string;
    videoCodec?: string;
    Part?: { key: string; size?: number }[];
  }[];
}

interface WantedIds {
  imdb?: string;
  tmdb?: string;
  tvdb?: string;
}

export class PlexNotConfiguredError extends Error {}
export class PlexUnreachableError extends Error {}

@Injectable()
export class PlexService {
  private settings: PlexSettings;
  private sectionsCache: { at: number; sections: PlexSection[] };
  private sectionIndexCache = new Map<string, { at: number; items: PlexMetadata[] }>();
  private resolvedUri: string;

  async getSettings(): Promise<PlexSettings> {
    if (!this.settings) {
      this.settings = (await WakoSettingsService.getByCategory<PlexSettings>(SETTINGS_CATEGORY)) || {
        clientId: 'wako-plex-' + Math.random().toString(36).slice(2) + Date.now().toString(36),
      };
      if (!this.settings.clientId) {
        this.settings.clientId = 'wako-plex-' + Date.now().toString(36);
      }
    }
    return this.settings;
  }

  private async saveSettings(changes: Partial<PlexSettings>) {
    const settings = await this.getSettings();
    Object.assign(settings, changes);
    this.sectionsCache = null;
    this.sectionIndexCache.clear();
    await WakoSettingsService.setByCategory(SETTINGS_CATEGORY, settings);
  }

  async isConfigured() {
    const settings = await this.getSettings();
    return !!settings.server?.accessToken && settings.server.connections.length > 0;
  }

  // ---------------------------------------------------------------- HTTP

  private async headers(token?: string) {
    const settings = await this.getSettings();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Plex-Product': PRODUCT,
      'X-Plex-Version': '1.0.0',
      'X-Plex-Client-Identifier': settings.clientId,
      'X-Plex-Platform': 'iOS',
      'X-Plex-Device-Name': 'wako',
    };
    if (token) {
      headers['X-Plex-Token'] = token;
    }
    return headers;
  }

  private async http<T>(method: 'GET' | 'POST' | 'DELETE', url: string, token?: string, timeoutMs = 10000) {
    return lastValueFrom(
      WakoHttpRequestService.request<T>(
        { method, url, headers: await this.headers(token), responseType: 'json' },
        null,
        timeoutMs,
      ),
    );
  }

  // ---------------------------------------------------------------- plex.tv sign-in

  async createPin(): Promise<PlexPin> {
    const pin = await this.http<PlexPin>('POST', `${PLEX_TV}/pins?strong=false`);
    return { id: pin.id, code: pin.code };
  }

  /**
   * Returns true once the user has entered the code on plex.tv/link
   */
  async checkPin(pin: PlexPin): Promise<boolean> {
    const result = await this.http<{ authToken?: string }>('GET', `${PLEX_TV}/pins/${pin.id}`);
    if (!result.authToken) {
      return false;
    }
    let username: string;
    try {
      const user = await this.http<{ username?: string; title?: string }>('GET', `${PLEX_TV}/user`, result.authToken);
      username = user.username || user.title;
    } catch (e) {}
    await this.saveSettings({ userToken: result.authToken, username });
    return true;
  }

  async getServers(): Promise<PlexServer[]> {
    const settings = await this.getSettings();
    if (!settings.userToken) {
      return [];
    }
    const resources = await this.http<any[]>(
      'GET',
      `${PLEX_TV}/resources?includeHttps=1&includeRelay=1`,
      settings.userToken,
    );
    return (resources || [])
      .filter((r) => (r.provides || '').split(',').includes('server') && r.accessToken)
      .map((r) => ({
        name: r.name,
        clientIdentifier: r.clientIdentifier,
        accessToken: r.accessToken,
        connections: (r.connections || [])
          .map((c) => ({ uri: c.uri, local: !!c.local, relay: !!c.relay, ipv6: !!c.IPv6 }))
          // Local first, then remote, relay as a last resort
          .sort((a, b) => +a.relay - +b.relay || +b.local - +a.local || +a.ipv6 - +b.ipv6)
          .map(({ uri, local, relay }) => ({ uri, local, relay })),
      }));
  }

  async selectServer(server: PlexServer) {
    this.resolvedUri = null;
    await this.saveSettings({ server, preferredUri: null });
  }

  async setManualServer(url: string, token: string) {
    const uri = url.trim().replace(/\/+$/, '');
    await this.selectServer({
      name: uri,
      clientIdentifier: '',
      accessToken: token.trim(),
      connections: [{ uri, local: false, relay: false }],
    });
  }

  async signOut() {
    this.resolvedUri = null;
    const settings = await this.getSettings();
    await this.saveSettings({ userToken: null, username: null, server: null, preferredUri: null, clientId: settings.clientId });
  }

  // ---------------------------------------------------------------- server connection

  /**
   * Finds a working address for the server (local network first, then remote, then relay)
   */
  async resolveServerUri(force = false): Promise<string> {
    const settings = await this.getSettings();
    if (!(await this.isConfigured())) {
      throw new PlexNotConfiguredError();
    }
    if (this.resolvedUri && !force) {
      return this.resolvedUri;
    }

    const token = settings.server.accessToken;
    const candidates = settings.server.connections.map((c) => c.uri);
    if (settings.preferredUri && candidates.includes(settings.preferredUri) && !force) {
      if (await this.ping(settings.preferredUri, token)) {
        this.resolvedUri = settings.preferredUri;
        return this.resolvedUri;
      }
    }

    const results = await Promise.all(candidates.map((uri) => this.ping(uri, token)));
    const uri = candidates.find((_, i) => results[i]);
    if (!uri) {
      throw new PlexUnreachableError();
    }
    this.resolvedUri = uri;
    if (uri !== settings.preferredUri) {
      settings.preferredUri = uri;
      await WakoSettingsService.setByCategory(SETTINGS_CATEGORY, settings);
    }
    return uri;
  }

  private async ping(uri: string, token: string) {
    try {
      await this.http('GET', `${uri}/identity`, token, 4000);
      return true;
    } catch (e) {
      return false;
    }
  }

  private async server<T>(path: string, timeoutMs = 15000): Promise<T> {
    const settings = await this.getSettings();
    const token = settings.server?.accessToken;
    let uri = await this.resolveServerUri();
    try {
      return await this.http<T>('GET', uri + path, token, timeoutMs);
    } catch (e) {
      // The address may have changed (e.g. left the home network): look for another one and retry once
      uri = await this.resolveServerUri(true);
      return await this.http<T>('GET', uri + path, token, timeoutMs);
    }
  }

  private async getMetadata(path: string, timeoutMs?: number): Promise<PlexMetadata[]> {
    const data = await this.server<{ MediaContainer?: { Metadata?: PlexMetadata[] } }>(path, timeoutMs);
    return data?.MediaContainer?.Metadata || [];
  }

  private async getSections(type: 'movie' | 'show'): Promise<PlexSection[]> {
    if (!this.sectionsCache || Date.now() - this.sectionsCache.at > 10 * 60 * 1000) {
      const data = await this.server<{ MediaContainer?: { Directory?: PlexSection[] } }>('/library/sections');
      this.sectionsCache = { at: Date.now(), sections: data?.MediaContainer?.Directory || [] };
    }
    return this.sectionsCache.sections.filter((s) => s.type === type);
  }

  /**
   * Whole library section, used as a fallback when the title search finds nothing (e.g. title in another language)
   */
  private async getSectionIndex(sectionKey: string, plexType: number) {
    const cacheKey = sectionKey + ':' + plexType;
    const cached = this.sectionIndexCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
      return cached.items;
    }
    const items = await this.getMetadata(`/library/sections/${sectionKey}/all?type=${plexType}&includeGuids=1`, 60000);
    this.sectionIndexCache.set(cacheKey, { at: Date.now(), items });
    return items;
  }

  // ---------------------------------------------------------------- matching

  async findMovie(movie: Movie): Promise<PlexMatch | null> {
    const wanted: WantedIds = { imdb: movie.ids?.imdb, tmdb: movie.ids?.tmdb?.toString() };
    const item = await this.findInLibrary('movie', 1, wanted, this.titlesOf(movie), movie.year);
    return item ? this.toMatch(item) : null;
  }

  async findEpisode(show: Show, episode: Episode): Promise<PlexMatch | null> {
    const wanted: WantedIds = {
      imdb: show.ids?.imdb,
      tmdb: show.ids?.tmdb?.toString(),
      tvdb: show.ids?.tvdb?.toString(),
    };
    const plexShow = await this.findInLibrary('show', 2, wanted, this.titlesOf(show), show.year);
    if (!plexShow) {
      return null;
    }
    const episodes = await this.getMetadata(`/library/metadata/${plexShow.ratingKey}/allLeaves`);
    const item = episodes.find((e) => e.parentIndex === episode.seasonNumber && e.index === episode.number);
    return item ? this.toMatch(item) : null;
  }

  private titlesOf(media: Movie | Show) {
    const titles = [media.title, media.originalTitle, ...Object.values(media.alternativeTitles || {})];
    return [...new Set(titles.filter((t) => typeof t === 'string' && t.trim()))].slice(0, 6);
  }

  private async findInLibrary(
    sectionType: 'movie' | 'show',
    plexType: number,
    wanted: WantedIds,
    titles: string[],
    year: number,
  ): Promise<PlexMetadata | null> {
    const sections = await this.getSections(sectionType);

    // 1. Quick search by title
    for (const section of sections) {
      for (const title of titles) {
        const items = await this.getMetadata(
          `/library/sections/${section.key}/all?type=${plexType}&includeGuids=1&title=${encodeURIComponent(title)}`,
        );
        const match = this.pickBest(items, wanted, titles, year);
        if (match) {
          return match;
        }
      }
    }

    // 2. Fallback: look through the whole section by IMDb / TMDB / TVDB id
    if (!wanted.imdb && !wanted.tmdb && !wanted.tvdb) {
      return null;
    }
    for (const section of sections) {
      const items = await this.getSectionIndex(section.key, plexType);
      const match = items.find((item) => this.idsCompare(item, wanted) === 'same');
      if (match) {
        return match;
      }
    }
    return null;
  }

  private pickBest(items: PlexMetadata[], wanted: WantedIds, titles: string[], year: number) {
    const byId = items.find((item) => this.idsCompare(item, wanted) === 'same');
    if (byId) {
      return byId;
    }
    const normalizedTitles = titles.map((t) => this.normalize(t));
    return (
      items.find(
        (item) =>
          this.idsCompare(item, wanted) === 'unknown' &&
          (normalizedTitles.includes(this.normalize(item.title)) ||
            normalizedTitles.includes(this.normalize(item.originalTitle))) &&
          (!year || !item.year || Math.abs(item.year - year) <= 1),
      ) || null
    );
  }

  /**
   * 'same' when an external id matches, 'different' when ids exist but none matches (e.g. a remake)
   */
  private idsCompare(item: PlexMetadata, wanted: WantedIds): 'same' | 'different' | 'unknown' {
    const guids = (item.Guid || []).map((g) => g.id);
    let comparable = false;
    for (const [source, id] of Object.entries(wanted)) {
      if (!id) {
        continue;
      }
      const ofSource = guids.filter((g) => g.startsWith(source + '://'));
      if (ofSource.length === 0) {
        continue;
      }
      comparable = true;
      if (ofSource.includes(`${source}://${id}`)) {
        return 'same';
      }
    }
    return comparable ? 'different' : 'unknown';
  }

  private normalize(title: string) {
    return (title || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]/g, '');
  }

  private toMatch(item: PlexMetadata): PlexMatch | null {
    const versions: PlexMediaVersion[] = [];
    (item.Media || []).forEach((media, mediaIndex) => {
      const part = media.Part?.[0];
      if (!part?.key) {
        return;
      }
      const resolution = (media.videoResolution || '').toLowerCase();
      const label = [
        resolution === '4k' ? '4K' : /^\d+$/.test(resolution) ? resolution + 'p' : resolution.toUpperCase(),
        (media.videoCodec || '').toUpperCase(),
        part.size ? (part.size / 1024 ** 3).toFixed(1).replace('.0', '') + ' GB' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      versions.push({ mediaIndex, partKey: part.key, label });
    });
    if (versions.length === 0) {
      return null;
    }
    return { ratingKey: item.ratingKey, title: item.title, viewOffset: item.viewOffset || 0, versions };
  }

  // ---------------------------------------------------------------- playback URLs

  /**
   * Original file, played as is (best quality, needs a player that supports the format: Infuse, VLC...)
   */
  async getDirectUrl(version: PlexMediaVersion) {
    const settings = await this.getSettings();
    const uri = await this.resolveServerUri();
    const separator = version.partKey.includes('?') ? '&' : '?';
    return `${uri}${version.partKey}${separator}X-Plex-Token=${encodeURIComponent(settings.server.accessToken)}`;
  }

  /**
   * HLS stream converted on the fly by the Plex server, works in any player
   */
  async getTranscodeUrl(match: PlexMatch, version: PlexMediaVersion, offsetSeconds = 0) {
    const settings = await this.getSettings();
    const uri = await this.resolveServerUri();
    const session = 'wako' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    const params: Record<string, string | number> = {
      path: `/library/metadata/${match.ratingKey}`,
      mediaIndex: version.mediaIndex,
      partIndex: 0,
      protocol: 'hls',
      offset: Math.floor(offsetSeconds),
      fastSeek: 1,
      directPlay: 0,
      directStream: 1,
      directStreamAudio: 1,
      subtitleSize: 100,
      audioBoost: 100,
      location: settings.preferredUri && this.isLocal(settings, uri) ? 'lan' : 'wan',
      subtitles: 'burn',
      copyts: 1,
      session,
      'X-Plex-Session-Identifier': session,
      'X-Plex-Product': PRODUCT,
      'X-Plex-Platform': 'iOS',
      'X-Plex-Client-Identifier': settings.clientId,
      'X-Plex-Token': settings.server.accessToken,
    };
    const query = Object.entries(params)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    return `${uri}/video/:/transcode/universal/start.m3u8?${query}`;
  }

  private isLocal(settings: PlexSettings, uri: string) {
    return !!settings.server?.connections.find((c) => c.uri === uri)?.local;
  }

  async getConnectionInfo() {
    const settings = await this.getSettings();
    const uri = await this.resolveServerUri(true);
    const connection = settings.server.connections.find((c) => c.uri === uri);
    return { uri, local: !!connection?.local, relay: !!connection?.relay };
  }
}
