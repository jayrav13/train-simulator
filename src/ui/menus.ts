import type { Region } from '../regions';
import type { Simulation } from '../sim/simulation';
import { versionHtml } from '../version';
import { infoHtml } from './info';

/** The menu and its pages, the Help list, the Details bar and the Info page. */
export class Menus {
  private readonly help = document.querySelector<HTMLElement>('#help')!;
  private readonly details = document.querySelector<HTMLElement>('#details')!;
  private readonly detailsButton = document.querySelector<HTMLButtonElement>('#details-button')!;
  private readonly info = document.querySelector<HTMLDialogElement>('#info')!;
  private readonly menu = document.querySelector<HTMLDialogElement>('#menu')!;
  /** The first page of the menu, and those behind its doors */
  private readonly pages = [...this.menu.querySelectorAll<HTMLElement>('[data-page]')];

  constructor() {
    for (const e of document.querySelectorAll('[data-version]')) e.innerHTML = versionHtml();
    for (const b of this.menu.querySelectorAll<HTMLElement>('[data-menu]')) b.addEventListener('click', () => {
      const to = b.dataset.menu!;
      if (to === 'close') this.menu.close();
      else this.turnTo(to);
    });
    this.menu.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || (this.page === 'top' && !e.repeat)) return;
      // One press goes back one page; the browser would close the menu.
      e.preventDefault();
      if (!e.repeat) this.turnTo('top');
    });
    this.bind('#details-button', () => this.toggleDetails());
    this.bind('#info-close', () => this.info.close());
    // A click on the dialog element itself is a click on its backdrop, or on the edge of the page inside it.
    for (const d of [this.info, this.menu]) d.addEventListener('click', (e) => {
      const { left, right, top, bottom } = d.getBoundingClientRect();
      if (e.target === d && (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom)) d.close();
    });
  }

  /** Give focus back to the page, so Space brakes instead of pressing the button again. */
  private bind(selector: string, action: () => void) {
    const b = document.querySelector<HTMLButtonElement>(selector)!;
    b.addEventListener('click', () => { action(); b.blur(); });
  }

  /** Describe the trip now being driven. */
  describe(sim: Simulation, region: Region) { this.info.querySelector('.content')!.innerHTML = infoHtml(sim, region); }

  /** Whether a page is open that pauses the train */
  get reading() { return this.info.open || this.menu.open; }

  /** Whether the Help list is showing */
  get helping() { return !this.help.hidden; }

  private get page() { return this.pages.find((p) => !p.hidden)!.dataset.page!; }

  private showPage(page: string) { for (const p of this.pages) p.hidden = p.dataset.page !== page; }

  /** Go to another page of the menu, with the focus on its way back, or on the door one came through. */
  private turnTo(page: string) {
    const from = this.page;
    this.showPage(page);
    this.menu.querySelector<HTMLElement>(page === 'top' ? `[data-menu=${from}]` : `[data-page=${page}] .back`)!.focus();
  }

  /** Always on its first page */
  openMenu() {
    this.showPage('top');
    this.menu.showModal();
  }

  closeMenu() { this.menu.close(); }

  /** Only one of these two is open at a time, as a small window has no room for both. */
  private show(help: boolean, details: boolean) {
    this.help.hidden = !help;
    this.details.hidden = !details;
    this.detailsButton.setAttribute('aria-expanded', String(details));
    document.body.classList.toggle('helping', help);
  }

  toggleHelp() { this.show(this.help.hidden !== false, false); }
  toggleDetails() { this.show(false, this.details.hidden !== false); }

  toggleInfo() {
    if (this.info.open) this.info.close();
    else this.info.showModal();
  }
}
