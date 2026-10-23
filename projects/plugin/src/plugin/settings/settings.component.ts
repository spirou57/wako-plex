import { ChangeDetectorRef, Component, Input, OnDestroy, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { BrowserService } from '@wako-app/mobile-sdk';
import { PlexPin, PlexServer, PlexService, PlexSettings } from '../services/plex.service';

@Component({
  standalone: false,
  templateUrl: './settings.component.html',
  styleUrls: ['./settings.component.scss'],
})
export class SettingsComponent implements OnInit, OnDestroy {
  @Input() isModal = false;

  settings: PlexSettings;
  servers: PlexServer[] = [];
  loadingServers = false;

  pin: PlexPin;
  pinError = false;
  private pinTimer: ReturnType<typeof setInterval>;
  private pinStartedAt: number;

  connection: { uri: string; local: boolean; relay: boolean };
  testing = false;
  testFailed = false;

  showManual = false;
  manualUrl = '';
  manualToken = '';

  constructor(
    private plex: PlexService,
    private modalCtrl: ModalController,
    private cd: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    await this.refresh();
    if (this.settings.userToken) {
      await this.loadServers();
    }
  }

  ngOnDestroy() {
    this.stopPin();
  }

  private async refresh() {
    this.settings = { ...(await this.plex.getSettings()) };
    if (this.settings.server && !this.settings.userToken) {
      this.manualUrl = this.settings.server.connections[0]?.uri || '';
      this.manualToken = this.settings.server.accessToken;
    }
    this.cd.detectChanges();
  }

  // ------------------------------------------------ sign in with a plex.tv/link code

  async signIn() {
    this.pinError = false;
    try {
      this.pin = await this.plex.createPin();
    } catch (e) {
      this.pinError = true;
      this.cd.detectChanges();
      return;
    }
    this.pinStartedAt = Date.now();
    this.cd.detectChanges();
    this.openLinkPage();

    this.pinTimer = setInterval(async () => {
      if (Date.now() - this.pinStartedAt > 10 * 60 * 1000) {
        this.stopPin();
        this.cd.detectChanges();
        return;
      }
      try {
        if (await this.plex.checkPin(this.pin)) {
          this.stopPin();
          await this.refresh();
          await this.loadServers();
        }
      } catch (e) {}
    }, 2500);
  }

  openLinkPage() {
    BrowserService.open('https://plex.tv/link');
  }

  cancelSignIn() {
    this.stopPin();
    this.cd.detectChanges();
  }

  private stopPin() {
    clearInterval(this.pinTimer);
    this.pinTimer = null;
    this.pin = null;
  }

  async signOut() {
    await this.plex.signOut();
    this.servers = [];
    this.connection = null;
    await this.refresh();
  }

  // ------------------------------------------------ server

  async loadServers() {
    this.loadingServers = true;
    this.cd.detectChanges();
    try {
      this.servers = await this.plex.getServers();
      const current = this.settings.server?.clientIdentifier;
      const stillThere = this.servers.find((s) => s.clientIdentifier === current);
      if (stillThere) {
        // Refresh addresses and token in case they changed
        await this.plex.selectServer(stillThere);
      } else if (this.servers.length === 1) {
        await this.plex.selectServer(this.servers[0]);
      }
      await this.refresh();
      if (this.settings.server) {
        await this.test();
      }
    } catch (e) {
      this.servers = [];
    }
    this.loadingServers = false;
    this.cd.detectChanges();
  }

  async selectServer(clientIdentifier: string) {
    const server = this.servers.find((s) => s.clientIdentifier === clientIdentifier);
    if (!server) {
      return;
    }
    await this.plex.selectServer(server);
    await this.refresh();
    await this.test();
  }

  async test() {
    this.testing = true;
    this.testFailed = false;
    this.connection = null;
    this.cd.detectChanges();
    try {
      this.connection = await this.plex.getConnectionInfo();
    } catch (e) {
      this.testFailed = true;
    }
    this.testing = false;
    this.cd.detectChanges();
  }

  async saveManual() {
    if (!this.manualUrl.trim() || !this.manualToken.trim()) {
      return;
    }
    let url = this.manualUrl.trim();
    if (!/^https?:\/\//.test(url)) {
      url = 'http://' + url;
    }
    if (!/:\d+$/.test(url.replace(/\/+$/, '')) && !/^https:/.test(url)) {
      url = url.replace(/\/+$/, '') + ':32400';
    }
    this.manualUrl = url;
    await this.plex.setManualServer(url, this.manualToken);
    await this.refresh();
    await this.test();
  }

  close() {
    this.modalCtrl.dismiss();
  }
}
