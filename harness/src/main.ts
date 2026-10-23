// Minimal stand-in for the wako app: loads the built add-on the same way wako does
// (SystemJS + shared externals) and renders its movie, episode and settings components.
import { Component, importProvidersFrom, Injector, ViewChild, ViewContainerRef, AfterViewInit } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { IonicModule } from '@ionic/angular';
import { IonicStorageModule } from '@ionic/storage-angular';
import { TranslateModule } from '@ngx-translate/core';
import { WakoPluginLoaderService } from '@wako-app/mobile-sdk';

const params = new URLSearchParams(location.search);
const manifestUrl = params.get('manifest') || 'http://localhost:8099/addon/manifest.json';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [IonicModule],
  template: `
    <ion-app>
      <ion-content>
        <h2 style="padding: 0 16px">Inception (2010)</h2>
        <div style="padding: 0 16px"><ng-container #movie></ng-container></div>
        <h2 style="padding: 0 16px">The Godfather (1972)</h2>
        <div style="padding: 0 16px"><ng-container #movie2></ng-container></div>
        <h2 style="padding: 0 16px">Breaking Bad S02E03</h2>
        <div style="padding: 0 16px"><ng-container #episode></ng-container></div>
        <h2 style="padding: 0 16px">Absent (2020)</h2>
        <div style="padding: 0 16px"><ng-container #missing></ng-container></div>
        <h2 style="padding: 0 16px">Réglages</h2>
        <ng-container #settings></ng-container>
        <pre id="status">{{ status }}</pre>
      </ion-content>
    </ion-app>
  `,
})
class AppComponent implements AfterViewInit {
  @ViewChild('movie', { read: ViewContainerRef }) movie: ViewContainerRef;
  @ViewChild('movie2', { read: ViewContainerRef }) movie2: ViewContainerRef;
  @ViewChild('episode', { read: ViewContainerRef }) episode: ViewContainerRef;
  @ViewChild('missing', { read: ViewContainerRef }) missing: ViewContainerRef;
  @ViewChild('settings', { read: ViewContainerRef }) settings: ViewContainerRef;
  status = 'loading';

  constructor(private injector: Injector) {}

  ngAfterViewInit() {
    WakoPluginLoaderService.initialize(this.injector);
    const loader = WakoPluginLoaderService.getInstance();
    loader.install(manifestUrl, 'fr').subscribe({
      next: () => {
        const base = { ids: {}, alternativeTitles: {}, imagesUrl: { poster: 'https://example.com/p.jpg' } };
        loader.createComponent('movies', this.movie, {
          movie: { ...base, title: 'Inception', originalTitle: 'Inception', year: 2010, ids: { imdb: 'tt1375666', tmdb: 27205 } },
        });
        loader.createComponent('movies', this.movie2, {
          movie: { ...base, title: 'The Godfather', originalTitle: 'The Godfather', year: 1972, ids: { imdb: 'tt0068646', tmdb: 238 } },
        });
        loader.createComponent('episodes', this.episode, {
          show: { ...base, title: 'Breaking Bad', originalTitle: 'Breaking Bad', year: 2008, ids: { tvdb: 81189, imdb: 'tt0903747' } },
          episode: { seasonNumber: 2, number: 3, code: 'S02E03' },
        });
        loader.createComponent('movies', this.missing, {
          movie: { ...base, title: 'Absent', originalTitle: 'Absent', year: 2020, ids: { imdb: 'tt0000001' } },
        });
        loader.createComponent('settings', this.settings);
        this.status = 'loaded';
        (window as any).harnessLoaded = true;
      },
      error: (e) => {
        this.status = 'error ' + e;
        console.error(e);
      },
    });
  }
}

bootstrapApplication(AppComponent, {
  providers: [
    importProvidersFrom(IonicModule.forRoot({ mode: 'ios' }), IonicStorageModule.forRoot({ name: 'wako' }), TranslateModule.forRoot()),
  ],
}).catch((e) => console.error(e));
