import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { PluginBaseModule, WakoProviders } from '@wako-app/mobile-sdk';
import { PlayButtonComponent } from './play-button/play-button.component';
import { PlexService } from './services/plex.service';
import { PluginService } from './services/plugin.service';
import { SettingsComponent } from './settings/settings.component';

@NgModule({
  imports: [CommonModule, FormsModule, IonicModule.forRoot(), TranslateModule.forRoot()],
  declarations: [PlayButtonComponent, SettingsComponent],
  // Do not use providedIn: 'root' in services, the add-on has its own injector
  providers: [PluginService, PlexService, ...WakoProviders],
})
export class PluginModule extends PluginBaseModule {
  static override pluginService = PluginService;
  static override settingsComponent = SettingsComponent;
  static override movieComponent = PlayButtonComponent;
  static override episodeComponent = PlayButtonComponent;
}
