import { ChangeDetectorRef, Component, Input, OnDestroy, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { BrowserService } from '@wako-app/mobile-sdk';
import { AllDebridPin, AllDebridService, AllDebridSettings, isMagnet } from '../services/alldebrid.service';

@Component({
  standalone: false,
  templateUrl: './settings.component.html',
  styleUrls: ['./settings.component.scss'],
})
export class SettingsComponent implements OnInit, OnDestroy {
  @Input() isModal = false;

  settings: AllDebridSettings;
  pin: AllDebridPin;
  pinError = false;
  private pinTimer: ReturnType<typeof setInterval>;

  showManual = false;
  manualKey = '';
  manualError = false;

  magnet = '';
  magnetResult: 'ready' | 'queued' | 'invalid' | 'error' | null = null;
  adding = false;

  constructor(
    private alldebrid: AllDebridService,
    private modalCtrl: ModalController,
    private cd: ChangeDetectorRef,
  ) {}

  async ngOnInit() {
    await this.refresh();
  }

  ngOnDestroy() {
    this.stopPin();
  }

  private async refresh() {
    this.settings = { ...(await this.alldebrid.getSettings()) };
    this.cd.detectChanges();
  }

  // ------------------------------------------------ sign in with a code on alldebrid.com/pin

  async signIn() {
    this.pinError = false;
    try {
      this.pin = await this.alldebrid.createPin();
    } catch (e) {
      this.pinError = true;
      this.cd.detectChanges();
      return;
    }
    this.cd.detectChanges();
    this.openPinPage();

    this.pinTimer = setInterval(async () => {
      if (Date.now() > this.pin.expiresAt) {
        this.stopPin();
        this.cd.detectChanges();
        return;
      }
      try {
        if (await this.alldebrid.checkPin(this.pin)) {
          this.stopPin();
          await this.refresh();
        }
      } catch (e) {}
    }, 3000);
  }

  openPinPage() {
    BrowserService.open(this.pin?.userUrl || 'https://alldebrid.com/pin/');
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

  async saveManual() {
    this.manualError = false;
    if (!this.manualKey.trim()) {
      return;
    }
    try {
      await this.alldebrid.setApiKey(this.manualKey);
      this.manualKey = '';
      await this.refresh();
    } catch (e) {
      this.manualError = true;
      this.cd.detectChanges();
    }
  }

  async signOut() {
    await this.alldebrid.signOut();
    await this.refresh();
  }

  // ------------------------------------------------ add a magnet

  async addMagnet() {
    this.magnetResult = null;
    const magnet = this.magnet.trim();
    if (!magnet) {
      return;
    }
    if (!isMagnet(magnet)) {
      this.magnetResult = 'invalid';
      return;
    }
    this.adding = true;
    this.cd.detectChanges();
    try {
      const added = await this.alldebrid.addMagnet(magnet);
      this.magnetResult = added.ready ? 'ready' : 'queued';
      this.magnet = '';
    } catch (e) {
      this.magnetResult = 'error';
    }
    this.adding = false;
    this.cd.detectChanges();
  }

  close() {
    this.modalCtrl.dismiss();
  }
}
