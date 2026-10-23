import { ChangeDetectorRef, Component, OnDestroy } from '@angular/core';
import { ActionSheetButton, ActionSheetController, ModalController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import {
  Episode,
  EpisodeDetailBaseComponent,
  Movie,
  MovieDetailBaseComponent,
  Show,
  WakoFileActionService,
  WakoSettingsService,
  WakoToastService,
} from '@wako-app/mobile-sdk';
import { Subscription } from 'rxjs';
import {
  PlexMatch,
  PlexMediaVersion,
  PlexNotConfiguredError,
  PlexService,
  SETTINGS_CATEGORY,
} from '../services/plex.service';
import { SettingsComponent } from '../settings/settings.component';

type State = 'searching' | 'found' | 'not-found' | 'not-configured' | 'error';

@Component({
  standalone: false,
  templateUrl: './play-button.component.html',
  styleUrls: ['./play-button.component.scss'],
})
export class PlayButtonComponent implements MovieDetailBaseComponent, EpisodeDetailBaseComponent, OnDestroy {
  state: State = 'searching';
  match: PlexMatch;

  private movie: Movie;
  private show: Show;
  private episode: Episode;
  private settingsSub: Subscription;

  constructor(
    private plex: PlexService,
    private translate: TranslateService,
    private actionSheetCtrl: ActionSheetController,
    private modalCtrl: ModalController,
    private fileAction: WakoFileActionService,
    private toast: WakoToastService,
    private cd: ChangeDetectorRef,
  ) {
    // Search again once the server has been configured (from this page or the add-on settings)
    this.settingsSub = WakoSettingsService.onChangeByCategory(SETTINGS_CATEGORY).subscribe(() => {
      if (this.state === 'not-configured' || this.state === 'error') {
        this.search();
      }
    });
  }

  ngOnDestroy() {
    this.settingsSub?.unsubscribe();
  }

  setMovie(movie: Movie) {
    this.movie = movie;
    this.search();
  }

  setShowEpisode(show: Show, episode: Episode) {
    this.show = show;
    this.episode = episode;
    this.search();
  }

  get label() {
    switch (this.state) {
      case 'searching':
        return this.translate.instant('button.searching');
      case 'found':
        return this.match.viewOffset > 60000
          ? this.translate.instant('button.resume', { time: this.formatTime(this.match.viewOffset / 1000) })
          : this.translate.instant('button.play');
      case 'not-found':
        return this.translate.instant('button.notFound');
      case 'not-configured':
        return this.translate.instant('button.configure');
      default:
        return this.translate.instant('button.error');
    }
  }

  async search() {
    this.state = 'searching';
    this.cd.detectChanges();
    try {
      this.match = this.movie
        ? await this.plex.findMovie(this.movie)
        : await this.plex.findEpisode(this.show, this.episode);
      this.state = this.match ? 'found' : 'not-found';
    } catch (e) {
      console.log('[wako-plex]', e);
      this.state = e instanceof PlexNotConfiguredError ? 'not-configured' : 'error';
    }
    this.cd.detectChanges();
  }

  async onClick() {
    if (this.state === 'not-configured') {
      const modal = await this.modalCtrl.create({ component: SettingsComponent, componentProps: { isModal: true } });
      await modal.present();
    } else if (this.state === 'error') {
      this.search();
    } else if (this.state === 'found') {
      this.choosePlayback();
    }
  }

  private async choosePlayback() {
    const match = this.match;
    const resumeAt = match.viewOffset > 60000 ? match.viewOffset / 1000 : 0;
    const buttons: ActionSheetButton[] = [];
    const multipleVersions = match.versions.length > 1;

    match.versions.forEach((version) => {
      const suffix = multipleVersions || version.label ? ` · ${version.label}` : '';
      if (resumeAt) {
        buttons.push({
          text: this.translate.instant('sheet.resume', { time: this.formatTime(resumeAt) }) + suffix,
          handler: () => void this.playDirect(version, resumeAt),
        });
      }
      buttons.push({
        text: this.translate.instant(resumeAt ? 'sheet.fromStart' : 'sheet.play') + suffix,
        handler: () => void this.playDirect(version, 0),
      });
    });

    buttons.push({
      text: this.translate.instant('sheet.transcode'),
      handler: () => void this.playTranscoded(match.versions[0], resumeAt),
    });
    buttons.push({ text: this.translate.instant('sheet.cancel'), role: 'cancel' });

    const sheet = await this.actionSheetCtrl.create({
      header: this.translate.instant('sheet.title'),
      subHeader: this.title(),
      buttons,
    });
    await sheet.present();
  }

  private async playDirect(version: PlexMediaVersion, seekTo: number) {
    try {
      const url = await this.plex.getDirectUrl(version);
      await this.fileAction.openWithDefaultActions(url, url, this.title(), this.poster(), seekTo || undefined);
    } catch (e) {
      this.toast.simpleMessage(this.translate.instant('button.error'));
    }
  }

  private async playTranscoded(version: PlexMediaVersion, seekTo: number) {
    try {
      // The transcoder starts at the offset itself, so the player must start at 0
      const url = await this.plex.getTranscodeUrl(this.match, version, seekTo);
      await this.fileAction.openWithDefaultActions(url, url, this.title(), this.poster());
    } catch (e) {
      this.toast.simpleMessage(this.translate.instant('button.error'));
    }
  }

  private title() {
    if (this.movie) {
      return this.movie.title;
    }
    return `${this.show.title} ${this.episode.code || ''}`.trim();
  }

  private poster() {
    return (this.movie || this.show)?.imagesUrl?.poster;
  }

  private formatTime(seconds: number) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }
}
