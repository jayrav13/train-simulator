/** Lets the browser draw what has changed so far. */
const drawn = () => new Promise<void>((done) => {
  // Hidden tabs draw nothing, so do not wait for them.
  setTimeout(done, 100);
  requestAnimationFrame(() => setTimeout(done));
});

/** The screen shown while a region loads. */
export class Loading {
  private readonly page = document.querySelector<HTMLElement>('#loading')!;
  private readonly title = this.page.querySelector('h1')!;
  private readonly bar = this.page.querySelector('progress')!;
  private readonly note = this.page.querySelector('p')!;

  get open() { return !this.page.hidden; }

  show(title: string) {
    this.title.textContent = title;
    this.page.hidden = false;
    this.bar.hidden = false;
    this.bar.value = 0;
    this.note.textContent = '';
  }

  /** Resolves once it is on the screen. */
  step(note: string, share: number) {
    if (this.note.textContent !== note) this.note.textContent = note;
    this.bar.value = share;
    return drawn();
  }

  hide() { this.page.hidden = true; }

  fail(title: string, note: string) {
    this.show(title);
    this.bar.hidden = true;
    this.note.textContent = note;
  }
}
