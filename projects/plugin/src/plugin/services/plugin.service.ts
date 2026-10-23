import { Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  Episode,
  ExplorerFile,
  ExplorerFolderItem,
  Movie,
  PluginBaseService,
  Show,
  WakoFileActionButton,
} from '@wako-app/mobile-sdk';

@Injectable()
export class PluginService extends PluginBaseService {
  constructor(private translate: TranslateService) {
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

  fetchExplorerFolderItem(): Promise<ExplorerFolderItem | ExplorerFolderItem[]> {
    return Promise.resolve([]);
  }

  getFileActionButtons(file: ExplorerFile): Promise<WakoFileActionButton[]> {
    return Promise.resolve([]);
  }
}
