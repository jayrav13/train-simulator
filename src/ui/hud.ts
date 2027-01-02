import { SAFETY, SCORE, zoneOf } from '../sim/config';
import type { Advice } from '../sim/advice';
import { nextLimit } from '../sim/next-limit';
import type { Alarm, Countdown, Safety } from '../sim/safety';
import type { Simulation } from '../sim/simulation';
import { total } from '../sim/score';
import { MPH } from '../sim/units';
import { Coach } from './coach';
import { Dial } from './dial';
import { heading, needsReverse, reverserLock } from './navigation';
import { READ, RideNotes } from './ride-notes';
import { distance, duration } from './units';
import { tint } from './slope';

/** `cab` and `track` are the limits in force, mph. */
export const alarmText = (alarm: Alarm, { cab, track, advice }: Pick<Safety, 'cab' | 'track' | 'advice'>): string => ({
  signal: 'Cab signal dropped',
  'cab-speed': `Over the ${cab.mph} mph signal limit: brake now`,
  'track-speed': `Over the ${track} mph track limit: brake now. Automatic stop above ${track + SAFETY.penaltyOver} mph`,
  curve: advice?.cause === 'limit' ? `${advice.mph} mph limit ahead: brake now` : 'Lower speed limit ahead: brake now',
  stop: 'Stop signal ahead: brake now',
  alerter: 'Alerter: are you still there?',
})[alarm];

/** What to do so that the train does not stop itself. */
export const adviceText = ({ cause, mph, brake, enough }: Advice): string => {
  const goal = cause === 'stop' ? 'the stop signal' : `${mph} mph`;
  if (enough) return cause === 'stop' ? 'Enough brake to stop in time' : `Enough brake. Hold it until ${goal}`;
  const hard = brake >= 1 ? 'Brake fully' : `Brake to ${Math.round(brake * 100)}%`;
  return `${hard} ${cause === 'stop' ? 'for' : 'to reach'} ${goal}`;
};

/** What would have avoided a penalty brake. */
export const lessonText = (penalty: Alarm, { advice, track }: Pick<Safety, 'advice' | 'track'>): string => {
  if (penalty === 'signal') return 'Next time, press Z or brake before the countdown ends';
  if (penalty === 'alerter') return 'Next time, press Z or move a lever before the countdown ends';
  if (penalty === 'track-speed') return `Next time, stay under ${track} mph`;
  const brake = Math.round(Math.max(advice?.brake ?? 0, SAFETY.suppression) * 100);
  return `Next time, brake to ${brake}%${brake < 100 ? ' or more' : ''} when the countdown starts`;
};
const PENALTY: Record<Alarm, string> = {
  signal: 'cab signal not acknowledged',
  'cab-speed': 'too long over the signal limit',
  'track-speed': 'too far over the track limit',
  curve: 'too fast for the limit ahead',
  stop: 'too fast for the stop signal ahead',
  alerter: 'alerter not answered',
};

/** In place of "Next limit" while only the end of the train is still in the slower part */
const CLEARING = 'Once the train clears';

/** In place of the time while the ride costs points, with what it has cost */
const ROUGH = 'Too rough';

export class Hud {
  private readonly out: Record<string, HTMLElement> = {};
  private readonly dials: Record<string, Dial> = {};
  private slipUntil = 0;
  private roughUntil = 0;
  private message = '';
  private messageUntil = 0;
  private readonly coach = new Coach();
  private readonly ride = new RideNotes();
  /** The stop ahead when last looked at */
  private ahead = '';
  /** The colour of the grade now, as it was last written to the page. */
  private shade = '';

  constructor(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-hud]').forEach((e) => { this.out[e.dataset.hud!] = e; });
    root.querySelectorAll<SVGElement>('[data-dial]').forEach((e) => { this.dials[e.dataset.dial!] = new Dial(e); });
  }

  private set(key: string, text: string) {
    const e = this.out[key];
    if (e.textContent !== text) e.textContent = text;
  }

  /** A limit flashes when its number changes: green if higher, orange if lower. */
  private limit(key: 'limit' | 'cabLimit', mph: number) {
    const e = this.out[key];
    const was = Number(e.textContent);
    if (mph === was) return;
    this.set(key, String(mph));
    const color = mph > was ? '#5cc489' : '#ffb02e';
    const lit = { background: color, color: '#11171c', boxShadow: `0 0 0 5px ${color}` };
    e.animate([lit, { offset: 0.2 }, { ...lit, offset: 0.4 }, { offset: 0.6 }, { ...lit, offset: 0.8 }, {}], { duration: 1500, easing: 'ease-out' });
  }

  /** A new trip has a clock of its own, so nothing timed by the old one may stay. */
  begin() {
    this.slipUntil = this.roughUntil = this.messageUntil = 0;
    this.coach.begin();
    this.ride.begin();
    this.ahead = '';
  }

  /** Show a short message for a moment, unless something more urgent is up. */
  say(text: string, seconds = 2.5) {
    this.message = text;
    this.messageUntil = performance.now() + seconds * 1000;
  }

  /** What it says now, by part, for the debug log. The speed of the trip is always there, so that a log says what it began with. */
  get shown(): Record<string, string> {
    const text = (key: string, frame = key) => (this.out[frame].hidden ? '' : this.out[key].textContent);
    return {
      'track limit': text('limit'), 'signal limit': text('cabLimit'), 'next limit': `${text('nextLabel') === CLEARING ? 'once the train clears, ' : ''}${text('next')}`, cab: text('cab'),
      message: text('alarm'), advice: text('slowText', 'slow'), hint: text('hint'),
      countdown: this.out.ack.hidden ? '' : 'acknowledge the signal', score: text('scoreNote').startsWith(ROUGH) ? ROUGH : '',
      'trip speed': text('rate'),
    };
  }

  private advice({ advice, penalty }: Safety, rate: number) {
    const a = penalty ? null : advice;
    this.countdown('slow', a && a.left !== null ? { left: a.left, total: a.total } : null, rate);
    this.out.slow.hidden = !a;
    if (!a) return;
    this.out.slow.classList.toggle('enough', a.enough);
    this.out.slow.classList.toggle('timed', a.left !== null);
    this.set('slowText', adviceText(a));
  }

  /** Counts the seconds the player really has, which are fewer when the trip runs faster. */
  private countdown(key: 'ack' | 'slow', time: Countdown | null, rate: number) {
    this.out[key].hidden = !time;
    this.out[key].classList.toggle('urgent', !!time && time.left / rate < 2);
    if (!time) return;
    this.set(`${key}Left`, `${(time.left / rate).toFixed(1)} s`);
    this.out[`${key}Bar`].style.width = `${(time.left / time.total) * 100}%`;
  }

  /** The score the trip is heading for, with whatever is costing points, and its parts for the menu. */
  private score({ score, train, calls, assisted, lastCall }: Simulation, rate: number) {
    this.out.scoring.hidden = !score;
    this.out.scoreParts.hidden = !score || score.result !== null;
    if (!score) return;
    const { points, result, late } = score;
    this.out.scoring.classList.toggle('over', result !== null);
    this.set('score', result ? '' : String(total(points)));
    const what = !score.near ? 'Heading for' : lastCall ? 'Finishing here' : 'Stopping here';
    this.set('scoreLabel', result ? 'Driving on' : assisted ? 'Not saved' : what);
    if (score.rough) this.roughUntil = train.time + rate;
    const rough = train.time < this.roughUntil;
    const slow = late > 0.5;
    const lost = SCORE.smooth - points.smooth;
    this.set('scoreNote', result ? 'Not scored' : rough ? (lost ? `${ROUGH}: −${lost}` : ROUGH) : `${duration(late)} ${slow ? 'late' : 'in hand'}`);
    this.out.scoring.classList.toggle('losing', !result && (rough || slow));
    const stops = calls.length > 1 ? `, ${score.stops.length} of ${calls.length} made` : '';
    this.set('scoreParts', `${what}: time ${points.time}, ride ${points.smooth}, stop ${points.stop}${stops}`);
  }

  /** Stops made or missed when last looked at */
  private stops = 0;

  /** `rate`: how much faster than life the trip runs. What the screen says stays as long as ever. */
  update(sim: Simulation, fps: number, { horn, bell, rate }: { horn: boolean; bell: boolean; rate: number }) {
    this.score(sim, rate);
    this.set('rate', `${rate}x`);
    this.out.fast.classList.toggle('on', rate !== 1);
    const { train, safety } = sim;
    const { route, controls: c, front, rear, speed } = train;
    const mph = Math.abs(speed) / MPH;
    const limit = route.limitOver(rear, front);
    this.set('speed', mph.toFixed(0));
    this.limit('limit', limit);
    this.limit('cabLimit', safety.cab.mph);
    this.out.limits.dataset.by = safety.limitedBy;
    this.out.speed.classList.toggle('over', mph > safety.limit + 1);
    const { cab } = safety;
    this.set('cab', `Cab signal: ${cab.name}`);
    this.out.cab.dataset.level = cab.mph >= 125 ? 'clear' : cab.mph > 30 ? 'caution' : cab.mph > 20 ? 'approach' : 'restricting';
    const halted = Math.abs(speed) < 0.05;
    const held = sim.signals.nextStop(front);
    // A signal behind the mark holds nobody up who has yet to reach that.
    const short = sim.next.mark - front > zoneOf(sim.trip.open) && !!held && held.s >= sim.next.mark;
    const wait = halted && held && held.s - front < 60 && !short;
    const ride = this.ride.next(sim, rate);
    if (ride) this.say(ride, READ);
    // Braking hard enough answers these, although the train is still above the curve for a while.
    const dealtWith = safety.advice?.enough && safety.alarm !== 'signal' && safety.alarm !== 'alerter';
    this.set('alarm', safety.penalty
      ? `Penalty brake: ${PENALTY[safety.penalty]}. ${halted ? 'Press Z to reset' : 'Wait for the train to stop'}. ${lessonText(safety.penalty, safety)}`
      : safety.alarm && !dealtWith ? alarmText(safety.alarm, safety)
        : performance.now() < this.messageUntil ? this.message
          : wait ? (held.kind === 'end' ? 'End of the line: this signal stays red' : 'Signal at stop: wait for it to clear') : '');
    this.out.alarm.dataset.kind = safety.penalty ? 'penalty' : safety.alarm && !dealtWith ? 'alarm' : 'info';

    this.countdown('ack', safety.pending, rate);
    this.set('ackHow', safety.pending?.alarm === 'alerter' ? 'or move a lever to answer' : 'or brake to answer');
    this.advice(safety, rate);

    const next = nextLimit(route, rear, front, safety.advice);
    this.set('nextLabel', next?.clearing ? CLEARING : 'Next limit');
    this.set('next', next ? `${next.mph} mph in ${distance(next.away)}` : 'no change ahead');

    const { origin, destination, next: call } = sim;
    this.set('trip', sim.trip.open ? `Toward ${destination.name}` : `${origin.name} to ${destination.name}`);
    const { away, place, hint } = heading(sim);
    this.set('away', away);
    this.set('place', place);
    // What to do is the autopilot's business, except that the doors are open.
    const told = this.coach.next(sim, !!wait, rate);
    if (sim.score?.result || (sim.autopilot && sim.doors === null)) this.set('hint', '');
    else if (hint !== null) this.set('hint', hint || told);
    if (hint !== null) this.out.hint.classList.toggle('enough', !hint && told.startsWith('Enough'));
    this.out.hint.classList.toggle('aside', sim.doors !== null);
    if (sim.trip.open && call.id !== this.ahead) {
      const passed = this.ahead && route.data.stations.find((st) => st.id === this.ahead);
      if (passed && Math.abs(speed) > 0.5 && front > passed.mark) this.say(`Passed ${passed.name}. Next: ${call.name}`);
      this.ahead = call.id;
    }
    this.out.autopilot.hidden = !sim.autopilot;
    this.out.auto.setAttribute('aria-pressed', String(sim.autopilot !== null));
    this.set('autoNote', sim.autopilot ? 'Driving now'
      : sim.score && !sim.assisted && !sim.score.result ? 'This trip will then not be saved' : 'Drives the train for you');
    const via = route.data.stations.find((st) => st.mark > front && st.mark > origin.mark && st.mark < call.mark);
    const at = sim.calls.indexOf(call);
    const then = at < 0 ? undefined : sim.calls[at + 1];
    this.out.viaPart.hidden = !via && !then;
    this.set('viaLabel', via ? `Passing ${via.name}` : 'Then');
    if (via) this.set('via', `in ${distance(via.mark - front)}, no stop`);
    else if (then) this.set('via', then.name);
    const stops = sim.score?.stops ?? [];
    if (stops.length !== this.stops) {
      this.stops = stops.length;
      const missed = stops[stops.length - 1]?.off === null && route.data.stations.find((st) => st.id === stops[stops.length - 1].station);
      if (missed) this.say(`You ran past ${missed.name}. No points for that stop; carry on to ${call.name}`);
    }

    const slope = route.grade((front + rear) / 2) * 100;
    const level = Math.abs(slope) < 0.005;
    this.set('grade', `${Math.abs(slope).toFixed(2)}%`);
    this.set('slope', level ? 'level' : slope > 0 ? 'up' : 'down');
    const { way, strength } = tint(slope);
    const shade = strength ? `${way} ${strength}` : '';
    if (shade !== this.shade) {
      this.shade = shade;
      const { dataset, style } = this.out.gradePart;
      dataset.way = way;
      style.setProperty('--steep', strength.toFixed(2));
    }
    const { brakes } = train;
    this.set('effort', train.electricBrake > 500
      ? `${Math.round(train.electricBrake / 1000)} kN braking`
      : `${Math.round(Math.abs(train.deliveredEffort) / 1000)} kN`);
    this.set('equalizing', brakes.equalizing.toFixed(0));
    this.set('pipe', brakes.pipe[0].toFixed(0));
    this.set('last', brakes.pipe[brakes.count - 1].toFixed(0));
    this.set('cylinder', brakes.cylinder[brakes.count - 1].toFixed(0));
    this.set('loco', brakes.cylinder[0].toFixed(0));
    this.set('main', brakes.main.toFixed(0));
    // Slips are often a few milliseconds long, so keep the lamp lit for a moment.
    if (train.vehicles.some((u) => u.slipping)) this.slipUntil = train.time + 0.6 * rate;
    this.out.slip.classList.toggle('on', train.time < this.slipUntil);
    this.out.horn.classList.toggle('on', horn);
    this.out.bell.classList.toggle('on', bell);
    this.out.sand.classList.toggle('on', c.sand);
    this.out.compressor.classList.toggle('on', brakes.compressor);
    this.set('rail', train.rail === 'leaves' ? 'Leaves' : train.rail === 'wet' ? 'Wet' : 'Dry');
    this.set('direction', c.reverser === 1 ? 'Forward' : 'Reverse');
    this.set('directionNow', c.reverser === 1 ? 'Forward' : 'Reverse');
    const lock = reverserLock(train);
    const direction = this.out.directionButton;
    direction.hidden = !needsReverse(sim);
    direction.dataset.reverse = String(c.reverser === -1);
    direction.setAttribute('aria-disabled', String(lock !== null));
    const title = lock ?? 'Change direction';
    if (direction.title !== title) direction.title = title;
    // An automatic stop works the brake and cuts the power, wherever the levers are.
    const cut = train.penalty && c.throttle > 0;
    this.set('throttleValue', cut ? 'Cut off' : `${Math.round(c.throttle * 100)}%`);
    this.out.throttleValue.classList.toggle('forced', cut);
    this.set('brakeValue', c.emergency ? 'Emergency' : train.penalty ? 'Penalty' : `${Math.round(c.brake * 100)}%`);
    this.set('independentValue', `${Math.round(c.independent * 100)}%`);
    this.out.brakeValue.classList.toggle('forced', c.emergency || train.penalty);
    this.dials.throttle.set(cut ? 0 : c.throttle);
    this.dials.brake.set(c.emergency || train.penalty ? 1 : c.brake);
    this.dials.independent.set(c.independent);
    this.set('fps', `${fps.toFixed(0)} fps`);
  }
}
