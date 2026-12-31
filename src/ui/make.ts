export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') =>
  Object.assign(document.createElement(tag), { textContent: text, className });

/** A button that acts, not one that sends a form */
export const press = (text: string, act: () => void, className = '') => {
  const b = Object.assign(make('button', text, className), { type: 'button' as const });
  b.addEventListener('click', act);
  return b;
};
