/** Which version of the game this is. `vite.config.ts` fills in the two names in capitals. */
declare const __VERSION__: string;
declare const __COMMIT__: string;

export const VERSION = __VERSION__;
/** The commit it was built from, or empty on a development server, where the files may have changed since */
export const COMMIT = import.meta.env.DEV ? '' : __COMMIT__;
export const REPO = 'https://github.com/jayrav13/train-simulator';

/** Version and exact build, and where the source is, as HTML. */
export const versionHtml = () => {
  const build = COMMIT ? `<a href="${REPO}/commit/${COMMIT}" target="_blank" rel="noopener">${COMMIT.slice(0, 7)}</a>` : 'development';
  return `Version ${VERSION} (${build}) · <a href="${REPO}" target="_blank" rel="noopener">Source on GitHub</a>`;
};
