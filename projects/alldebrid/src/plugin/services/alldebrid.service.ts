import { Injectable } from '@angular/core';
import { Episode, Movie, Show, WakoHttpRequestService, WakoSettingsService } from '@wako-app/mobile-sdk';
import { lastValueFrom } from 'rxjs';

export const SETTINGS_CATEGORY = 'alldebrid_addon_settings';
const API = 'https://api.alldebrid.com';
const AGENT = 'wako-alldebrid';
const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|mpg|mpeg|flv)$/i;

export interface AllDebridSettings {
  apiKey?: string;
  username?: string;
  isPremium?: boolean;
}

export interface AllDebridPin {
  pin: string;
  check: string;
  userUrl: string;
  expiresAt: number;
}

export interface AllDebridMagnet {
  id: number;
  filename: string;
  size: number;
  statusCode: number;
  status: string;
  ready: boolean;
  downloaded?: number;
  uploadDate?: number;
}

export interface AllDebridFile {
  name: string;
  /** full path inside the magnet, e.g. "Season 1/ep1.mkv" */
  path: string;
  size: number;
  /** locked alldebrid.com/f/... link, to give to unlock() */
  link: string;
  magnetId: number;
}

export interface AllDebridFolder {
  name: string;
  folders: AllDebridFolder[];
  files: AllDebridFile[];
}

export class AllDebridNotConfiguredError extends Error {}
export class AllDebridApiError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

interface RawNode {
  n: string;
  s?: number;
  l?: string;
  e?: RawNode[];
}

/** Lower case, no accents, no punctuation: "L'Été d'Amélie" -> "l ete d amelie" */
export function normalize(text: string) {
  return (text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isVideo(name: string) {
  return VIDEO_EXT.test(name);
}

export function isMagnet(text: string) {
  const value = (text || '').trim();
  return /^magnet:\?/i.test(value) || /^[a-f0-9]{40}$/i.test(value) || /^[a-z2-7]{32}$/i.test(value);
}

@Injectable()
export class AllDebridService {
  private settings: AllDebridSettings;
  private magnetsCache: { at: number; magnets: AllDebridMagnet[] };
  private filesCache = new Map<number, AllDebridFile[]>();

  async getSettings(): Promise<AllDebridSettings> {
    if (!this.settings) {
      this.settings = (await WakoSettingsService.getByCategory<AllDebridSettings>(SETTINGS_CATEGORY)) || {};
    }
    return this.settings;
  }

  private async saveSettings(changes: Partial<AllDebridSettings>) {
    const settings = await this.getSettings();
    Object.assign(settings, changes);
    this.invalidate();
    await WakoSettingsService.setByCategory(SETTINGS_CATEGORY, settings);
  }

  async isConfigured() {
    return !!(await this.getSettings()).apiKey;
  }

  invalidate() {
    this.magnetsCache = null;
    this.filesCache.clear();
  }

  // ---------------------------------------------------------------- HTTP

  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    options: { query?: Record<string, string | string[]>; body?: Record<string, string>; auth?: boolean; apiKey?: string } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.auth !== false) {
      const apiKey = options.apiKey || (await this.getSettings()).apiKey;
      if (!apiKey) {
        throw new AllDebridNotConfiguredError();
      }
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
    const params = new URLSearchParams({ agent: AGENT });
    Object.entries(options.query || {}).forEach(([key, value]) =>
      (Array.isArray(value) ? value : [value]).forEach((v) => params.append(key, v)),
    );
    let body: any = null;
    if (options.body) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = options.body;
    }

    const response: any = await lastValueFrom(
      WakoHttpRequestService.request<any>(
        { method, url: `${API}${path}?${params.toString()}`, headers, body, responseType: 'json' },
        null,
        20000,
      ),
    );
    if (response?.status === 'error') {
      const code = response.error?.code || 'ERROR';
      if (code === 'AUTH_BAD_APIKEY' || code === 'AUTH_MISSING_APIKEY') {
        await this.saveSettings({ apiKey: null, username: null });
        throw new AllDebridNotConfiguredError();
      }
      throw new AllDebridApiError(code, response.error?.message || code);
    }
    return response?.data as T;
  }

  // ---------------------------------------------------------------- sign in (PIN or API key)

  async createPin(): Promise<AllDebridPin> {
    const data = await this.call<{ pin: string; check: string; user_url: string; expires_in: number }>(
      'GET',
      '/v4.1/pin/get',
      { auth: false },
    );
    return {
      pin: data.pin,
      check: data.check,
      userUrl: data.user_url,
      expiresAt: Date.now() + (data.expires_in || 600) * 1000,
    };
  }

  /** true once the user has entered the PIN on alldebrid.com/pin */
  async checkPin(pin: AllDebridPin): Promise<boolean> {
    const data = await this.call<{ activated: boolean; apikey?: string }>('POST', '/v4/pin/check', {
      auth: false,
      body: { check: pin.check, pin: pin.pin },
    });
    if (!data.activated || !data.apikey) {
      return false;
    }
    await this.setApiKey(data.apikey);
    return true;
  }

  async setApiKey(apiKey: string) {
    const key = apiKey.trim();
    const data = await this.call<{ user: { username: string; isPremium: boolean } }>('GET', '/v4/user', {
      apiKey: key,
    });
    await this.saveSettings({ apiKey: key, username: data.user.username, isPremium: !!data.user.isPremium });
  }

  async signOut() {
    await this.saveSettings({ apiKey: null, username: null, isPremium: null });
  }

  // ---------------------------------------------------------------- magnets

  /** Adds a magnet (or a 40 characters hash). Resolves with the magnet; `ready` is true if AllDebrid already has it. */
  async addMagnet(magnet: string): Promise<{ id: number; name: string; ready: boolean }> {
    const data = await this.call<{ magnets: { id?: number; name?: string; ready?: boolean; error?: any }[] }>(
      'POST',
      '/v4/magnet/upload',
      { body: { 'magnets[]': magnet.trim() } },
    );
    const result = data.magnets?.[0];
    if (!result || result.error) {
      throw new AllDebridApiError(result?.error?.code || 'MAGNET_INVALID_URI', result?.error?.message || 'Invalid magnet');
    }
    this.invalidate();
    return { id: result.id, name: result.name, ready: !!result.ready };
  }

  async getMagnets(force = false): Promise<AllDebridMagnet[]> {
    if (!force && this.magnetsCache && Date.now() - this.magnetsCache.at < 30000) {
      return this.magnetsCache.magnets;
    }
    const data = await this.call<{ magnets: any[] }>('POST', '/v4.1/magnet/status');
    const magnets: AllDebridMagnet[] = (data.magnets || [])
      .map((m) => ({
        id: m.id,
        filename: m.filename,
        size: m.size,
        status: m.status,
        statusCode: m.statusCode,
        ready: m.statusCode === 4,
        downloaded: m.downloaded,
        uploadDate: m.uploadDate,
      }))
      .sort((a, b) => (b.uploadDate || 0) - (a.uploadDate || 0));
    this.magnetsCache = { at: Date.now(), magnets };
    return magnets;
  }

  async deleteMagnet(id: number) {
    await this.call('POST', '/v4/magnet/delete', { body: { id: String(id) } });
    this.invalidate();
  }

  /** Flat list of the files of the given magnets (several magnets per request) */
  async getFiles(magnetIds: number[]): Promise<AllDebridFile[]> {
    const missing = magnetIds.filter((id) => !this.filesCache.has(id));
    for (let i = 0; i < missing.length; i += 20) {
      const batch = missing.slice(i, i + 20);
      const data = await this.call<{ magnets: { id: string | number; files?: RawNode[]; error?: any }[] }>(
        'POST',
        '/v4/magnet/files',
        { query: { 'id[]': batch.map(String) } },
      );
      (data.magnets || []).forEach((m) => {
        const id = Number(m.id);
        this.filesCache.set(id, m.error ? [] : this.flatten(m.files || [], id, ''));
      });
    }
    return magnetIds.flatMap((id) => this.filesCache.get(id) || []);
  }

  async getTree(magnetId: number): Promise<AllDebridFolder> {
    const data = await this.call<{ magnets: { id: string | number; files?: RawNode[] }[] }>('POST', '/v4/magnet/files', {
      query: { 'id[]': [String(magnetId)] },
    });
    return this.toTree('', data.magnets?.[0]?.files || [], magnetId, '');
  }

  private flatten(nodes: RawNode[], magnetId: number, parent: string): AllDebridFile[] {
    return nodes.flatMap((node) => {
      const path = parent ? `${parent}/${node.n}` : node.n;
      return node.e
        ? this.flatten(node.e, magnetId, path)
        : [{ name: node.n, path, size: node.s || 0, link: node.l, magnetId }];
    });
  }

  private toTree(name: string, nodes: RawNode[], magnetId: number, parent: string): AllDebridFolder {
    const folder: AllDebridFolder = { name, folders: [], files: [] };
    nodes.forEach((node) => {
      const path = parent ? `${parent}/${node.n}` : node.n;
      if (node.e) {
        folder.folders.push(this.toTree(node.n, node.e, magnetId, path));
      } else {
        folder.files.push({ name: node.n, path, size: node.s || 0, link: node.l, magnetId });
      }
    });
    return folder;
  }

  /** Turns a locked alldebrid.com/f/... link into a direct, streamable https URL */
  async unlock(link: string): Promise<{ url: string; filename: string }> {
    let data = await this.call<{ link: string; filename: string; delayed?: number }>('POST', '/v4/link/unlock', {
      body: { link },
    });
    if (data.delayed) {
      // The file is being generated: wait for it (up to ~1 minute)
      for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const delayed = await this.call<{ status: number; link?: string }>('POST', '/v4/link/delayed', {
          body: { id: String(data.delayed) },
        });
        if (delayed.status === 2 && delayed.link) {
          return { url: delayed.link, filename: data.filename };
        }
        if (delayed.status === 3) {
          break;
        }
      }
      throw new AllDebridApiError('LINK_DELAYED_TIMEOUT', 'The file is not ready yet');
    }
    return { url: data.link, filename: data.filename };
  }

  // ---------------------------------------------------------------- matching wako media with account files

  async findMovieFiles(movie: Movie): Promise<AllDebridFile[]> {
    const titles = this.titlesOf(movie);
    return this.findFiles(titles, (file) => this.hasYear(file, movie.year));
  }

  async findEpisodeFiles(show: Show, episode: Episode): Promise<AllDebridFile[]> {
    const titles = this.titlesOf(show);
    return this.findFiles(titles, (file) => this.isEpisode(file.name, episode.seasonNumber, episode.number));
  }

  /** A matching magnet that AllDebrid is still downloading (not ready, not failed) */
  async hasPendingMagnet(media: Movie | Show): Promise<boolean> {
    const titles = this.titlesOf(media);
    return (await this.getMagnets()).some((m) => {
      const name = ` ${normalize(m.filename)} `;
      return m.statusCode < 4 && titles.some((t) => name.includes(` ${t} `));
    });
  }

  private titlesOf(media: Movie | Show) {
    const titles = new Set<string>();
    [media.title, media.originalTitle, ...Object.values(media.alternativeTitles || {})].forEach((t) => {
      const n = normalize(t);
      if (n) {
        titles.add(n);
      }
    });
    return [...titles];
  }

  private async findFiles(titles: string[], keep: (file: AllDebridFile) => boolean): Promise<AllDebridFile[]> {
    const magnets = (await this.getMagnets()).filter((m) => m.ready);
    // Release names contain the title: only look inside the magnets that could match
    const candidates = magnets.filter((m) => {
      const name = ` ${normalize(m.filename)} `;
      return titles.some((t) => name.includes(` ${t} `));
    });
    if (!candidates.length) {
      return [];
    }
    const files = await this.getFiles(candidates.map((m) => m.id));
    const byMagnet = new Map(candidates.map((m) => [m.id, m]));
    return files
      .filter((file) => isVideo(file.name) && keep(file))
      .filter((file) => {
        // The title may be in the folder name only (e.g. "Show.S01/S01E02.mkv"): check the whole path
        const text = ` ${normalize(byMagnet.get(file.magnetId)?.filename + ' ' + file.path)} `;
        return titles.some((t) => text.includes(` ${t} `));
      })
      .sort((a, b) => b.size - a.size);
  }

  private hasYear(file: AllDebridFile, year?: number) {
    if (!year) {
      return true;
    }
    // Accept the year +/- 1 (release years differ between databases) in the file or its folder
    return [year, year - 1, year + 1].some((y) => new RegExp(`(^|[^0-9])${y}([^0-9]|$)`).test(file.path));
  }

  isEpisode(name: string, season: number, episode: number) {
    const s = String(season).padStart(2, '0');
    const e = String(episode).padStart(2, '0');
    const patterns = [
      new RegExp(`s0*${season}[ ._-]*e0*${episode}(?![0-9])`, 'i'),
      new RegExp(`(^|[^0-9a-z])0*${season}x0*${episode}(?![0-9])`, 'i'),
      new RegExp(`season[ ._-]*0*${season}[ ._-]*episode[ ._-]*0*${episode}(?![0-9])`, 'i'),
    ];
    return patterns.some((p) => p.test(name)) || name.includes(`S${s}E${e}`);
  }
}
