// What a game to play by hand does with its steps, with a made-up screen in place of a browser.
import { rmSync } from 'node:fs';
import { afterAll, expect, it, vi } from 'vitest';

// The queue of this computer is not touched.
const folder = vi.hoisted(() => { const kept = process.env.XDG_CACHE_HOME; process.env.XDG_CACHE_HOME = `${process.env.TMPDIR ?? '/tmp'}/play-test-${process.pid}-${Date.now()}`; return { kept, own: process.env.XDG_CACHE_HOME }; });
import { Game } from '../tools/agents/play.mjs';
import { ended, farewell } from '../tools/agents/games.mjs';
afterAll(() => { rmSync(folder.own, { recursive: true, force: true }); if (folder.kept === undefined) delete process.env.XDG_CACHE_HOME; else process.env.XDG_CACHE_HOME = folder.kept; });

const ALERTER = { alerter: true, urgent: 'Alerter: are you still there?', messages: ['Alerter: are you still there?'] };
const PENALTY = { urgent: 'Penalty brake: alerter not answered. Wait for the train to stop. Next time, press Z or move a lever before the countdown ends' };
/** A game whose screen shows `screen`, on which Z takes the alerter away */
function made(screen = {}) {
  const now = { alerter: false, speed: '40', away: '1.0 mi', place: 'to Hamilton', score: '100', messages: [], urgent: '', page: '', ...screen };
  const pressed = [];
  const browser = {
    run: async (js) => (js.includes('data-hud=speed') ? { ...now } : undefined),
    send: async (what, { type, code }) => { if (type?.endsWith('Down')) pressed.push(code); if (code === 'KeyZ' && now.alerter) Object.assign(now, { alerter: false, urgent: '', messages: [] }); },
  };
  const game = new Game(browser, { out: '', size: [1, 1] });
  Object.assign(game, { waits: () => {}, rest: () => {} });
  const act = (text, caller = {}) => game.act(text, Object.assign(caller, { by: caller.by ?? Date.now() + 1e6 }));
  return { now, pressed, game, act };
}

it('answers the alerter only if asked to, also one that is there already', async () => {
  const { act, pressed, now } = made(ALERTER);
  expect(await act('wait 5')).toContain('STOPPED during "wait 5", as an alarm came up: Alerter');
  expect(pressed).toEqual([]);
  const said = await act('answer alerter; wait 0.2');
  expect(said).toContain('Z answered it');
  expect(said).not.toContain('STOPPED');
  // The mode stays on.
  Object.assign(now, ALERTER);
  expect(await act('wait 0.1')).toContain('Z answered it');
  expect(pressed).toEqual(['KeyZ', 'KeyZ']);
});

it('never takes a penalty for the alerter', async () => {
  const { act, pressed } = made(PENALTY);
  const said = await act('answer alerter; wait 5');
  expect(said).toContain('as an alarm came up: Penalty brake');
  expect(said).not.toContain('answered it');
  expect(pressed).toEqual([]);
});

it('does no step that nobody would hear of, and tells what was not heard', async () => {
  const { act, pressed } = made();
  expect(await act('press W', { gone: true })).toBe('');
  expect(await act('press W', { by: Date.now() + 1000 })).toContain('NOTHING WAS DONE');
  expect(pressed).toEqual([]);
  const caller = {};
  setTimeout(() => { caller.gone = true; }, 150);
  await act('press W; wait 50; press S', caller);
  const next = await act('press A');
  expect(next).toContain('The call before was cut off');
  expect(next).toContain('1.0 mi to Hamilton');
  expect(next).toContain('STOPPED during "wait 50", as the command');
  expect(pressed).toEqual(['KeyW', 'KeyA']);
  expect(await act('press A')).not.toContain('cut off');
});

it('counts the seconds of the call in which the browser is lost', () => {
  const { game } = made();
  Object.assign(game, { played: 20, running: true, began: Date.now() - 80_000 });
  expect(game.where).toMatch(/^100 s were played/);
});

it('keeps why a game ended, by its number too, and whether anybody was told', () => {
  ended();
  farewell('the browser was lost', false);
  expect(ended(1)).toBeUndefined();
  expect(ended(process.pid)).toMatchObject({ why: 'the browser was lost', open: false, told: false });
  expect(ended()).toMatchObject({ told: true });
});
