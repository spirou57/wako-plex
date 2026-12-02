import { Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  Episode,
  ExplorerFile,
  ExplorerFolderItem,
  ExplorerItem,
  KodiOpenParams,
  Movie,
  OpenMedia,
  PluginBaseService,
  Show,
  WakoFileActionButton,
  WakoFileActionService,
} from '@wako-app/mobile-sdk';
import { from, Observable } from 'rxjs';
import { AllDebridFolder, AllDebridService, isVideo } from './alldebrid.service';

const PLUGIN_ID = 'plugin.alldebrid';

@Injectable()
export class PluginService extends PluginBaseService {
  constructor(
    private translate: TranslateService,
    private alldebrid: AllDebridService,
    private fileAction: WakoFileActionService,
  ) {
    super();
  }

  initialize() {}

  afterInstall() {}

  setTranslation(lang: string, translations: any) {
    this.translate.setTranslation(lang, translations);
    // setDefaultLang was renamed setFallbackLang in ngx-translate 17
    const translate = this.translate as any;
    if (typeof translate.setFallbackLang === 'function') {
      translate.setFallbackLang(lang);
    } else {
      translate.setDefaultLang(lang);
    }
    this.translate.use(lang);
  }

  customAction(action: string, data: any) {}

  beforeMovieMiddleware(movie: Movie): Promise<Movie> {
    return Promise.resolve(movie);
  }

  afterMovieMiddleware(movie: Movie): Promise<Movie> {
    return Promise.resolve(movie);
  }

  beforeShowMiddleware(show: Show): Promise<Show> {
    return Promise.resolve(show);
  }

  afterShowMiddleware(show: Show): Promise<Show> {
    return Promise.resolve(show);
  }

  beforeEpisodeMiddleware(show: Show, episode: Episode): Promise<Episode> {
    return Promise.resolve(episode);
  }

  afterEpisodeMiddleware(show: Show, episode: Episode): Promise<Episode> {
    return Promise.resolve(episode);
  }

  // ------------------------------------------------------------ file explorer: browse the account

  async fetchExplorerFolderItem(): Promise<ExplorerFolderItem | ExplorerFolderItem[]> {
    if (!(await this.alldebrid.isConfigured())) {
      return { isRoot: true, title: 'AllDebrid', label: 'AllDebrid', parentId: null, folderId: 'root', items: [] };
    }
    return this.rootFolder();
  }

  private async rootFolder(): Promise<ExplorerFolderItem> {
    const magnets = (await this.alldebrid.getMagnets(true)).filter((m) => m.ready);
    const items: ExplorerItem[] = magnets.map((magnet) => ({
      id: `magnet-${magnet.id}`,
      pluginId: PLUGIN_ID,
      label: magnet.filename,
      type: 'folder',
      createdAt: magnet.uploadDate ? new Date(magnet.uploadDate * 1000).toISOString() : undefined,
      fetchChildren: from(this.magnetFolder(magnet.id, magnet.filename)),
      deleteAction: from(this.alldebrid.deleteMagnet(magnet.id).then(() => true)),
    }));
    return { isRoot: true, title: 'AllDebrid', label: 'AllDebrid', parentId: null, folderId: 'root', items };
  }

  private async magnetFolder(magnetId: number, title: string): Promise<ExplorerFolderItem> {
    const tree = await this.alldebrid.getTree(magnetId);
    return this.toExplorerFolder(tree, `magnet-${magnetId}`, title, 'root', true);
  }

  private toExplorerFolder(
    tree: AllDebridFolder,
    folderId: string,
    title: string,
    parentId: string,
    isRoot: boolean,
  ): ExplorerFolderItem {
    const items: ExplorerItem[] = [
      ...tree.folders.map<ExplorerItem>((sub) => {
        const subId = `${folderId}/${sub.name}`;
        return {
          id: subId,
          pluginId: PLUGIN_ID,
          label: sub.name,
          type: 'folder',
          fetchChildren: new Observable<ExplorerFolderItem>((subscriber) => {
            subscriber.next(this.toExplorerFolder(sub, subId, sub.name, folderId, false));
            subscriber.complete();
          }),
        };
      }),
      ...tree.files
        .filter((file) => isVideo(file.name))
        .map<ExplorerItem>((file) => ({
          id: `${folderId}/${file.name}`,
          pluginId: PLUGIN_ID,
          label: file.name,
          type: 'file',
          // No link here on purpose: wako then calls getFileActionButtons(), where the file is unlocked on demand
          file: { id: file.link, size: file.size, customData: { link: file.link, name: file.name } },
        })),
    ];
    return {
      isRoot: false,
      title,
      label: title,
      parentId,
      folderId,
      items,
      goToParentAction: isRoot ? from(this.rootFolder()) : undefined,
    };
  }

  // ------------------------------------------------------------ tapping a file: unlock it, then wako's usual players

  async getFileActionButtons(
    file: ExplorerFile,
    title?: string,
    posterUrl?: string,
    seekTo?: number,
    openMedia?: OpenMedia,
    kodiOpenParams?: KodiOpenParams,
  ): Promise<WakoFileActionButton[]> {
    const link = file.customData?.link || file.id;
    const { url, filename } = await this.alldebrid.unlock(link);
    return this.fileAction.getFileActionButtons(
      url,
      url,
      title || filename || file.customData?.name,
      posterUrl,
      seekTo,
      openMedia,
      kodiOpenParams,
    );
  }
}
