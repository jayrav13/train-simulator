import type { Region } from '../regions';
import type { Simulation } from '../sim/simulation';
import { versionHtml } from '../version';
import { infoHtml } from './info';

/** The Help list and Info page, with their buttons. */
export class Menus {
  private readonly help = document.querySelector<HTMLElement>('#help')!;
  private readonly info = document.querySelector<HTMLDialogElement>('#info')!;
  private readonly helpButton = document.querySelector<HTMLButtonElement>('#help-button')!;

  constructor() {
    for (const e of document.querySelectorAll('[data-version]')) e.innerHTML = versionHtml();
    this.bind('#help-button', () => this.toggleHelp());
    this.bind('#info-button', () => this.toggleInfo());
    this.bind('#info-close', () => this.info.close());
    // A click on the dialog element itself is a click on its backdrop.
    this.info.addEventListener('click', (e) => { if (e.target === this.info) this.info.close(); });
  }

  /** Give focus back to the page, so Space brakes instead of pressing the button again. */
  private bind(selector: string, action: () => void) {
    const b = document.querySelector<HTMLButtonElement>(selector)!;
    b.addEventListener('click', () => { action(); b.blur(); });
  }

  /** Describe the trip now being driven. */
  describe(sim: Simulation, region: Region) { this.info.querySelector('.content')!.innerHTML = infoHtml(sim, region); }

  get reading() { return this.info.open; }

  toggleHelp() {
    this.help.hidden = !this.help.hidden;
    this.helpButton.setAttribute('aria-expanded', String(!this.help.hidden));
  }

  toggleInfo() {
    if (this.info.open) this.info.close();
    else this.info.showModal();
  }
}
