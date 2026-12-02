import { ChangeDetectorRef, Component, OnDestroy } from '@angular/core';
import { ActionSheetButton, ActionSheetController, AlertController, ModalController } from '@ionic/angular';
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
  AllDebridFile,
  AllDebridNotConfiguredError,
  AllDebridService,
  isMagnet,
  SETTINGS_CATEGORY,
} from '../services/alldebrid.service';
import { SettingsComponent } from '../settings/settings.component';

type State = 'searching' | 'found' | 'pending' | 'not-found' | 'not-configured' | 'error';

@Component({
  standalone: false,
  templateUrl: './play-button.component.html',
  styleUrls: ['./play-button.component.scss'],
})
export class PlayButtonComponent implements MovieDetailBaseComponent, EpisodeDetailBaseComponent, OnDestroy {
  state: State = 'searching';
  files: AllDebridFile[] = [];
  busy = false;

  private movie: Movie;
  private show: Show;
  private episode: Episode;
  private settingsSub: Subscription;

  constructor(
    private alldebrid: AllDebridService,
    private translate: TranslateService,
    private actionSheetCtrl: ActionSheetController,
    private alertCtrl: AlertController,
    private modalCtrl: ModalController,
    private fileAction: WakoFileActionService,
    private toast: WakoToastService,
    private cd: ChangeDetectorRef,
  ) {
    // Search again once the account has been connected (from this page or the add-on settings)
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
        return this.translate.instant(this.files.length > 1 ? 'button.playMany' : 'button.play', {
          count: this.files.length,
        });
      case 'pending':
        return this.translate.instant('button.pending');
      case 'not-found':
        return this.translate.instant('button.notFound');
      case 'not-configured':
        return this.translate.instant('button.configure');
      default:
        return this.translate.instant('button.error');
    }
  }

  async search(force = false) {
    this.state = 'searching';
    this.cd.detectChanges();
    try {
      if (force) {
        await this.alldebrid.getMagnets(true);
      }
      this.files = this.movie
        ? await this.alldebrid.findMovieFiles(this.movie)
        : await this.alldebrid.findEpisodeFiles(this.show, this.episode);
      if (this.files.length) {
        this.state = 'found';
      } else {
        this.state = (await this.alldebrid.hasPendingMagnet(this.movie || this.show)) ? 'pending' : 'not-found';
      }
    } catch (e) {
      console.log('[wako-alldebrid]', e);
      this.state = e instanceof AllDebridNotConfiguredError ? 'not-configured' : 'error';
    }
    this.cd.detectChanges();
  }

  async onClick() {
    switch (this.state) {
      case 'not-configured': {
        const modal = await this.modalCtrl.create({ component: SettingsComponent, componentProps: { isModal: true } });
        await modal.present();
        break;
      }
      case 'error':
        this.search();
        break;
      case 'pending':
        this.search(true);
        break;
      case 'not-found':
        this.askMagnet();
        break;
      case 'found':
        this.chooseFile();
        break;
    }
  }

  // ---------------------------------------------------------------- play

  private async chooseFile() {
    if (this.files.length === 1) {
      return this.play(this.files[0]);
    }
    const buttons: ActionSheetButton[] = this.files.slice(0, 15).map((file) => ({
      text: `${file.name} · ${this.formatSize(file.size)}`,
      handler: () => void this.play(file),
    }));
    buttons.push({ text: this.translate.instant('sheet.addMagnet'), handler: () => void this.askMagnet() });
    buttons.push({ text: this.translate.instant('sheet.cancel'), role: 'cancel' });
    const sheet = await this.actionSheetCtrl.create({
      header: this.translate.instant('sheet.title'),
      subHeader: this.title(),
      buttons,
    });
    await sheet.present();
  }

  private async play(file: AllDebridFile) {
    this.busy = true;
    this.cd.detectChanges();
    try {
      const { url } = await this.alldebrid.unlock(file.link);
      await this.fileAction.openWithDefaultActions(url, url, this.title(), this.poster());
    } catch (e) {
      console.log('[wako-alldebrid]', e);
      this.toast.simpleMessage(this.translate.instant('button.playError'));
    }
    this.busy = false;
    this.cd.detectChanges();
  }

  // ---------------------------------------------------------------- add a magnet

  private async askMagnet() {
    const alert = await this.alertCtrl.create({
      header: this.translate.instant('add.title'),
      subHeader: this.title(),
      message: this.translate.instant('add.help'),
      inputs: [{ name: 'magnet', type: 'url', placeholder: 'magnet:?xt=urn:btih:…' }],
      buttons: [
        { text: this.translate.instant('sheet.cancel'), role: 'cancel' },
        { text: this.translate.instant('add.confirm'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { data, role } = await alert.onDidDismiss();
    const magnet = (data?.values?.magnet || '').trim();
    if (role !== 'confirm' || !magnet) {
      return;
    }
    if (!isMagnet(magnet)) {
      this.toast.simpleMessage(this.translate.instant('add.invalid'));
      return;
    }
    this.busy = true;
    this.cd.detectChanges();
    try {
      const added = await this.alldebrid.addMagnet(magnet);
      this.toast.simpleMessage(this.translate.instant(added.ready ? 'add.ready' : 'add.queued'));
    } catch (e) {
      console.log('[wako-alldebrid]', e);
      this.toast.simpleMessage(this.translate.instant('add.error'));
    }
    this.busy = false;
    await this.search(true);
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

  private formatSize(bytes: number) {
    if (!bytes) {
      return '';
    }
    const gb = bytes / 1024 ** 3;
    return gb >= 1 ? `${gb.toFixed(1)} Go` : `${Math.round(bytes / 1024 ** 2)} Mo`;
  }
}
