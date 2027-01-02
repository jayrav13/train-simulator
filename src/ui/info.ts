/**
 * The Info page. Keep it in step with the simulator: CLAUDE.md requires every change in
 * behaviour to be reflected here. Take figures from the config rather than typing them.
 */
import { DRAWN, LOW } from './arrival';
import { GRADES } from './stop-marks';
import { between, choices } from '../network';
import { REGIONS, type Region } from '../regions';
import type { Simulation } from '../sim/simulation';
import { ACS64, ADHESION, ADVICE, AIR, AMFLEET, PLAN, SAFETY, SCORE, TRACTION, zoneOf } from '../sim/config';
import { RATES } from '../sim/clock';
import { AFTER } from '../render/cab/look';
import { CAB } from '../sim/signals';
import { SUN } from '../render/haze';
import { G, MPH } from '../sim/units';
import { versionHtml } from '../version';
import { LOG_DAYS } from './log';
import { SPAN } from './map/view';
import { duration } from './units';

const SUN_HEIGHT = (Math.asin(SUN.y) * 180) / Math.PI;
const n = (x: number, digits = 0) => x.toLocaleString('en-US', { maximumFractionDigits: digits });
const kN = (x: number) => `${n(x / 1000)} kN`;
const MW = (x: number) => `${n(x / 1e6, 1)} MW`;
const rows = (list: string[][]) => list.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');

export const SECTIONS = ['run', 'score', 'driving', 'panel', 'signals', 'protection', 'sound', 'brakes', 'power', 'grip', 'route', 'accuracy', 'credits'] as const;

export function infoHtml({ route, train, trip, origin, destination, calls, score }: Pick<Simulation, 'route' | 'train' | 'trip' | 'origin' | 'destination' | 'calls' | 'score'>, region: Region): string {
  const { stations, speedLimits, signals } = route.data;
  const km = (destination.mark - origin.mark) / 1000;
  const { about } = region;
  const y = route.data.y;
  const way = y[y.length - 1] > y[0] ? 'north' : 'south';
  const stops = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
  const listed = REGIONS.map((r) => `${r.name} (${stops(choices(r).map((s) => s.name))})`).join(' or ');
  const due = score?.arrivals ?? [];
  const passed = between(region, origin.id, destination.id).map((s) => s.name);
  const kind = trip.open ? '' : calls.length > 1 ? `This is a local trip: you also stop at ${stops(calls.slice(0, -1).map((c) => c.name))}. `
    : passed.length ? `This is an express trip: you run past ${stops(passed)} without stopping. ` : '';
  const tonnes = train.vehicles.reduce((t, u) => t + u.spec.mass, 0) / 1000;
  const coaches = train.vehicles.length - 1;
  const limits = speedLimits.map((l, i) =>
    [`${i ? `From ${n(l.s / 1000, 1)} km` : 'Start of route'}`, `${l.mph} mph`]);

  return `
<section id="first"><h2>Your first trip</h2>
<ol>
<li>Hold <kbd>A</kbd> to release the brake, then hold <kbd>W</kbd> for power. The letters beside each dial are its keys: left for less, right for more. A note at the top says what to do until the train moves.</li>
<li>Stay under both limits on the desk. When a panel at the top says to brake, hold <kbd>D</kbd> until the dial shows what it asks for.</li>
<li>If an alarm asks for <kbd>Z</kbd>, press it.</li>
<li>${trip.open ? 'To stop at a station, brake' : 'A note says when to brake for your stop. Brake'} early, ease off as you slow, and stand still within the green light at the mark. Then hold <kbd>D</kbd> to 100%.</li>
</ol>
<p><kbd>Space</kbd> is the emergency brake, not “go”. If you press it, wait until the train stands still, press it again and release the brake. To just watch, press <kbd>L</kbd>: the autopilot drives.</p></section>

<section id="run"><h2>The run</h2>
<p>You drive an Amtrak ACS-64 electric locomotive with ${coaches} Amfleet I coaches ${way} from ${origin.name} to ${destination.name} on the ${about.railway}, ${n(km, 1)} km (${n(km / 1.609344, 1)} miles). The train is ${n(train.length)} m long and weighs about ${n(tonnes)} tonnes.</p>
${about.invented ? `<p>${about.invented}</p>
` : ''}<p>${trip.held.length ? `The signal at the end of the ${origin.name} platform is red at first. Wait for it to clear. ` : ''}${trip.traffic ? `Another train left ${origin.name} ${duration(trip.traffic.ahead)} minutes before you and makes the same stops, so expect to slow down behind it. ` : ''}${kind}${trip.open ? `You are driving in open mode, without a timetable or score. Every station on the way is open to you: putting the brake fully on within ${zoneOf(true)} m of the mark, either side, opens the doors for ${PLAN.doors} seconds, and running through is fine too. The panel at the top left shows the next station. The last signal of the line stays red, and at the end of the line you can choose to run back the other way.</p>` : `Stop with the front of the train at the station mark. Within ${SCORE.finishWithin} m of it, either side, putting the brake fully on ends the trip; with less brake you can still move closer. If you run more than ${SCORE.stopNone} m past, stop, press <kbd>R</kbd> and back up, or the stop earns no points. ${calls.length > 1 ? `At a stop on the way, full brake opens the doors. They stay open for ${PLAN.doors} seconds and hold the brakes; then release and carry on. Run more than ${PLAN.missed} m past one and it is missed. ` : ''}The panel at the top left shows how far off you are, and a note at the top of the screen says what to do.</p>`}
<p>A turning arrow floats over the mark of your next stop, and light along the track shows how far from it a stop still counts: ${zoneOf(false)} m either side in Career, and ${zoneOf(true)} m in open mode. The front of the train should stop in it. Green, with walls taller than the train, is where a stop earns points, or opens the doors in open mode; amber is where a Career stop counts but earns none for the stop. The arrow turns green when the front of the train is in the green part.</p>
<p>The main menu has two modes. Career is a trip from one station to another, with a timetable and a score. Open is just driving: pick where to start and which end of the line to head for. No signal is held at red when you start in open mode, and nothing is saved.</p>
<p>In Career you can run between any two stations of a region, either way: ${listed}. Choose on the map of the line in the main menu, which opens at launch, after arriving, or at any time with <kbd>N</kbd>: pick a start on the left and a destination on the right. Where there are stations in between, choose Local to stop at each or Express to run past them; each keeps its own top score. Every trip starts with a new train at the platform.</p>
<p>The address of the page names the trip you are on, so you can bookmark or share it, and reloading starts that trip again. While the main menu is open the address names no trip, and reloading brings you back to the menu. Links made before trips had such addresses still work, and open as express.</p></section>

<section id="score"><h2>Your score</h2>
<p>${trip.open ? 'You are in open mode, which has no score. In Career, each' : 'Each'} trip is scored out of ${SCORE.time + SCORE.smooth + SCORE.stop}.${trip.open ? '' : ` This one is timetabled at ${duration(due[due.length - 1])} minutes${train.rail === 'leaves' ? ', with more time for the leaves on the rails' : ''}.`}${!trip.open && calls.length > 1 ? ` You are due at ${stops(calls.map((c, i) => `${c.name} at ${duration(due[i])}`))}.` : ''} On a local trip, the points for time and stop are the average over all its stops, a missed stop counts as none, and the points lost to a rough ride are divided by the number of stops, so long and short trips compare fairly.</p>
<table><tr><th>Part</th><th>Points</th><th>How it works</th></tr>${rows([
    ['Time', `${SCORE.time}`, `Arrive by the timetabled time for full points, then lose one for every ${SCORE.secondsPerPoint} seconds late. Being early earns nothing extra. The clock starts at once. The timetable is worked out from the track, limits and train for a careful driver, with some time to spare for signals and the train ahead, and ${PLAN.dwell} seconds at each stop on the way. It is made for dry rail, and has room for wet rail. Leaves on the rails add the time that their low grip costs a careful driver who uses sand, for the part of the trip that you drive on them.`],
    ['Smooth ride', `${SCORE.smooth}`, `Lose points while accelerating or braking harder than ${SCORE.push} m/s², and for sudden changes, such as stopping with the brake still well on. Full power from a standing start can be a little too much with few coaches or downhill, and 80% is mostly gentle enough. Ease the brake to its lowest step for the last few metres. A full service stop from 80 mph costs most of them, and an emergency or penalty stop can cost them all.`],
    ['Stop', `${SCORE.stop}`, `Full points within ${SCORE.stopFull} m of the mark, falling to none at ${SCORE.stopNone} m. You can finish up to ${SCORE.finishWithin} m away, without these points.`],
  ])}</table>
<p>The top right shows the score you are heading for, and its parts are in the menu. It expects a clear line ahead and a perfect stop, so time in hand shrinks when signals hold you up. The note beside it turns orange while you are late or the ride is too rough. The trip ends when you have stood within ${SCORE.finishWithin} m of the mark with the brake fully on for ${SCORE.settle} seconds. Then Main menu lets you choose another, Retry runs the same trip again, and Drive on keeps you in the train. The score goes away then: nothing you do after arriving is scored or saved.</p>
<p>When you arrive, the last screen draws your trip as the line you ran over, with the stations you passed. Under each stop are how good it was, how far from the mark you stood, and its points for time, ride and stop; those below ${LOW * 100}% of what could be had are amber, and a missed stop has none for time and stop. Points for the ride are for the stretch to that stop, so their average can differ a little from the ride’s points for the trip. At the top is your place among all your trips on the same line, in the same direction and with the same stops; equal scores share a place. Below are the last ${DRAWN + 1} of those scores by date, and what cost you the most. If the autopilot helped, your score is shown beside the others but not ranked. See in Career opens the trip in your list, or the map if it was not saved, and closing Career brings you back.</p>
<p>That screen also tells how long you were ${SAFETY.alarmOver} mph or more over the track limit, how often the train stopped itself, and the energy it took from the wires and gave back by braking. Career keeps these with each trip. They cost no points themselves, but an automatic stop costs time and is rough.</p>
<p>Career (<kbd>C</kbd>, also in both menus) opens on a map of the line, with every station on it and the stretches you have driven in blue. Beside a name are your best stops ever, going north and going south, by how far the front of the train stood from the mark: ${GRADES.map((g) => `${g.name.toLowerCase()} (${g.note})`).join(', ')}. Without a mark, you have not stopped there yet. These are names only and change no points. Pick a station for its last five stops, its stops by date, the trips that stopped there, and a button to drive there each way from the station before. Drag the map to move it, and zoom with the wheel, <kbd>+</kbd> and <kbd>-</kbd>; <kbd>0</kbd> shows the whole line again. With the keyboard, the up and down arrows go from station to station. Trips lists every finished trip on the line and marks your top scores: the best for one direction between two stations, local or express. Press a trip for its details. Trips are saved only in this browser and at this web address, so clearing its site data removes them. Export saves them all to a file, and Import adds the trips in such a file that are not there yet, for a backup or to move to another browser. If they do not fit in what the browser can hold, none are added. Trips dated more than a day in the future are left out. A trip can be saved only once it is finished, not partway. Trips that the autopilot drove any part of are not saved. The timetable and the points are this simulator's own rules, not Amtrak's.</p></section>

<section id="driving"><h2>How to drive</h2>
<ol>
<li>When the signal clears, hold <kbd>A</kbd> until the brake reads 0%. Wait a few seconds for the coaches to release: watch “Car cyl.” fall to 0.</li>
<li>Hold <kbd>W</kbd> for power. Power is cut whenever the train brake is applied.</li>
<li>Stay under both limits: Signal is what the signals ahead allow, and Track is what the line allows. The lower one applies, and is shown larger.</li>
<li>Brake early with <kbd>D</kbd>. A full service stop from 100 mph takes roughly 1.2 km on dry rail. 30 to 60% is a comfortable stop.</li>
<li>Ease the brake off as you slow, so the train stops gently at the mark.</li>
</ol>
<p><b>Emergency</b> (<kbd>Space</kbd>) empties the brake pipe and cannot be undone until you stop. Press <kbd>Space</kbd> again, release the brakes, then wait for the pipe to refill. Reversing (<kbd>R</kbd>, or the Direction button, which appears when you have run past a stop or are in reverse) works only when stopped with power off. Press <kbd>H</kbd> for every key.</p>
<p>Drag to turn the chase camera (<kbd>1</kbd>) and scroll to zoom. If a building hides the locomotive, the camera turns slowly to a clear view by itself, and returns to yours once that has been free for a few seconds. At a stop it does the same where the roof over a platform hides the locomotive, and goes back as the train leaves. At a road or foot bridge it comes in low behind the train, goes under with it and then returns to your view, and it goes through the frame of a steel bridge in the same way. Where columns, girders or name boards stand close to the track, as at a platform, it takes the side of the train with more room on the way ahead, or comes in over the track; if you are looking from high above, it passes over. Under a building over the line, as at Secaucus Junction, it goes in with the train from high up too, unless you are so far away that you see the whole place. At a stop it turns a little if a pole of the wires stands in front of the locomotive, but not once you have set a view of your own.</p>
<p>Camera <kbd>2</kbd> puts you in the engineer's seat, on the right of the cab. The levers there move with yours. The screens show, from the left, the motors and air reservoirs, brake pipe pressure, speed and the locomotive's brake cylinders, and the cab signal with both limits; the lower one is brighter. Everything you need to drive is also on the panel below, so you never have to read them. Drag to look around, as far as a seated engineer can turn: to the windows in both doors, up at the blinds and down at the desk. At a stand or while paused the view stays where you leave it. It turns back ahead when the train moves off, ${AFTER} seconds after you let go while it is moving, and when you press <kbd>2</kbd> again.</p>
<p>Camera <kbd>4</kbd> shows the line from the very front of the train, with no cab around it. Drag to look around there too: further up and down than in the cab, and to both sides until just before the locomotive would come into view. It stays and turns back ahead in the same way as camera <kbd>2</kbd>.</p>
<p><b>Autopilot</b> (<kbd>L</kbd>, or on the first page of the menu) drives for you: it keeps to the limits and signals, answers alarms and stops at every station of the trip, gently enough to lose no points for the ride. On slippery rail it pulls only as hard as the wheels can hold, and sands before they slip. Turn it on at any time, even in the middle of a run. A blue button above the desk shows that it is driving. Press it, <kbd>L</kbd> or any driving key to take over; the levers stay where they are. In Career, a trip it drives any part of is not saved, so it asks first. It cannot back up: past a stop on the way it goes on to the next one, and past the last one it leaves the train to you. It stays on for Retry and for a run back, but a trip you pick in the main menu starts with you driving. It is a simple driver made for this simulator, not a real system.</p>
<p><b>Speed of the trip:</b> the menu (<kbd>Esc</kbd>) can run a trip at ${RATES.slice(1).map((r) => `${r}x`).join(' or ')}, to get through the quiet stretches. Change it as often as you like; a blue label above the desk shows it while it is not 1x. The train, signals, doors, clock and the train ahead all go faster together, so braking takes the same distance and the speedometer still shows the train's own speed, but you have less time to act. Levers move under a held key as fast as ever, messages stay as long, and alarm countdowns show the seconds you really have: ${SAFETY.acknowledge} seconds are ${SAFETY.acknowledge / RATES[RATES.length - 1]} at ${RATES[RATES.length - 1]}x. Such trips are scored and saved like any other, and every new trip starts at 1x.</p>
<p>While the autopilot drives, the address ends in <code>&amp;auto</code>, so reloading or sharing it starts the trip with the autopilot. Open <a href="profile.html?region=${region.id}" target="_blank">the route profile</a> for a map, grades and curves.</p></section>

<section id="panel"><h2>Reading the panel</h2>
<p>The desk along the bottom has what you drive by: dials for how much power, train brake and locomotive brake you are asking for, then your speed and limits, then the next signal and the grade. While an automatic stop is braking, the brake dial shows 100% and power reads “Cut off”, wherever the levers are. At the top left is how far it is to your next stop and the next change of limit, with the map of the line below; at the top right are your score and the menu. Alarms and advice appear between them.</p>
<p>The map at the left shows the line with the way you are going at the top. The white dot is the front of your train and points the way it moves; blue is the line up to your last stop, and grey is what lies behind you or beyond that. White stations are where you stop, small grey ones are behind you or passed without stopping. Your next stop is always named, at the upper edge if it is further away than the map reaches. The station you are heading for is above the map, shortened if its name is long. Names stand to the right of the line, or to the left where there is no room for them. Where neither has room, some are left out. By itself the map zooms to keep the next stop in sight and comes closer as you do. The wheel over the map, its buttons, or <kbd>+</kbd> and <kbd>-</kbd> zoom from about ${SPAN.least} m to the whole line, and <kbd>0</kbd> or Next stop follows again. <kbd>V</kbd> hides the map and brings it back, and your choice is remembered in this browser. In windows less than about 1160 wide it makes way while the list of keys is open.</p>
<p>Details (<kbd>G</kbd>) opens a bar on top of the desk with the motors, air pressures, rail and direction. A label for the speed of the trip and lamps for wheel slip, sand, horn and bell appear above the desk only while they are on; the compressor’s shows with the details. The menu (<kbd>Esc</kbd>) pauses the train and holds everything else. While the train is paused or a page covers it, the view is drawn only when something in it changes, which saves power. Its first page has your trip and points so far, the autopilot, the speed of the trip, Career and the main menu. Sounds and weather are behind Settings; this page, the list of keys, the debug log and the version are behind Help. <kbd>Esc</kbd> or the button at the top goes back a page, and <kbd>Esc</kbd> on the first page goes back to the train. The screen is laid out for windows of 900 × 600 or larger; below about 1160 wide the strip of signals ahead is left out.</p>
<table>${rows([
    ['Speed', 'Turns red when you are over the limit that applies.'],
    ['Signal / Track', 'Your two speed limits. The lower one applies, and is shown larger. A limit flashes when its number changes: green if it rose, orange if it fell. The signal limit keeps trains apart; the track limit comes from the line itself, such as a curve or the way through a station. The track limit rises only once the whole train has passed into the faster section.'],
    ['Next limit', 'At the top: the next change of the track limit, and how far the front of the train is from it. Where the limit rises, the label then changes to “Once the train clears” and the distance is what is left until the last coach is through, when the Track sign changes too. A lower limit further on is shown instead if you must brake for it first, or if a rise before it is too short to be of use. When a note says to brake for a limit ahead, this always shows the same one.'],
    ['Colored bar', 'Name of the cab signal, which sets the signal limit.'],
    ['Equal.', 'Equalizing reservoir: the pressure your brake handle is asking for.'],
    ['Pipe / Last car', 'Brake pipe pressure at the front and back. The back lags behind.'],
    ['Car cyl. / Loco cyl.', 'Brake cylinder pressure, which presses the brakes on. The locomotive shows less while its motors do the braking.'],
    ['Main', 'Air supply for all of it, refilled by the compressor.'],
    ['Motors', 'Pulling force at the wheels, or electric braking force.'],
    ['Direction', 'Forward or reverse, in the details. Its button above the desk is dimmed when it cannot be changed: stop and set power to 0% first.'],
    ['Grade', 'Slope under the train, at the right of the desk. Uphill slows you and downhill makes braking take longer.'],
  ])}</table><p>Pressures are in psi.</p>
<p>At the right of the desk is the next signal, how far away it is and why it shows what it does. The strip in it covers the next 3 miles: you are the white arrow, the orange block is the train ahead, whose distance is below even when it is further away, and the lights are the next three signals (R red, Y yellow, YG yellow and green, G green). Real drivers cannot see the train ahead, so press <kbd>T</kbd> to hide the strip and the distance to it.</p></section>

<section id="signals"><h2>Signals</h2>
<p>Signals keep trains apart. When yours are not clear, you are usually waiting for the train ahead to move away, and your limit rises as soon as it does, even between signals. The line is divided into blocks. The cab signal depends on how many signals ahead of you are clear before the next one at stop:</p>
<table><tr><th>Cab signal</th><th>Top speed</th><th>Meaning</th><th>Code, pulses a minute (100 Hz / 250 Hz)</th></tr>${rows([
    [CAB.clear, 'Three or more signals ahead are clear'],
    [CAB.cab80, 'Two clear, then stop'],
    [CAB.approachLimited, 'One clear, then stop'],
    [CAB.approach, 'The next signal is at stop'],
    [CAB.restricting, 'Another train is in your block'],
  ].map(([a, meaning]) => {
    const c = a as (typeof CAB)['clear'];
    return [c.name, `${c.mph} mph`, meaning as string, c.code.map((x) => x || 'none').join(' / ')];
  }))}</table>
<p>Lineside signals show red for stop, yellow when the next signal is red, yellow and green when one more is clear, and green beyond that. There are ${signals.length} facing you on your track. Those for trains the other way are not shown.${about.invented ? ' These are the Northeast Corridor’s signals, not the ones used here.' : ''} Real trains receive the cab signal as pulses of current in the rails, which is what the codes are.</p></section>

<section id="protection"><h2>Alarms and automatic braking</h2>
<p><kbd>Z</kbd> means “I'm alert and I saw that.” It does not slow the train. Moving the brake up answers a cab signal drop as well, which is easier than in a real cab. When it is needed, a countdown at the top of the screen shows the time left before the train stops itself. The cab signal countdown waits while you are stationary.</p>
<table><tr><th>Alarm</th><th>What to do</th><th>If you don't</th></tr>${rows([
    ['Cab signal dropped', 'Press <kbd>Z</kbd>, or move the brake up', `The train stops itself after ${SAFETY.acknowledge} seconds`],
    ['Over the signal limit', `Get below it, or brake to at least ${n(SAFETY.suppression * 100)}%`, `Sounds at ${SAFETY.alarmOver} mph over. The train stops itself after ${SAFETY.brakeWithin} seconds`],
    ['Over the track limit', 'Brake', `Sounds at ${SAFETY.alarmOver} mph over, and the train stops itself above ${SAFETY.penaltyOver} mph over. The countdown shows when that will be if you are still gaining speed. You always get at least ${SAFETY.notice} seconds of warning first`],
    ['Lower limit ahead', 'Brake as much as the panel says', `The train stops itself soon after the countdown ends, and never within ${SAFETY.notice} seconds of the first warning. Braking to ${n(SAFETY.suppression * 100)}% or more in that time counts as an answer`],
    ['Controlled signal at stop ahead', 'Brake as much as the panel says', `Stops itself about ${SAFETY.stopMargin} m or more before the signal`],
    ['Alerter', 'Press <kbd>Z</kbd> or move a control', `Sounds after ${SAFETY.alerter} seconds without input, and stops the train ${SAFETY.alerterWarning} seconds later`],
  ])}</table>
<p>When you need to brake for something ahead, a panel at the top says how far to move the brake and to what speed, for example “Brake to 50% to reach 40 mph”. It appears once a brake of ${n(ADVICE.from * 100)}% is needed. The countdown is the time in which full braking would still be enough; begin early and the amount shown will do. It turns green when your brake is enough: hold it until you are down to the speed. It allows for the slope, the weather and the time the brakes need. Real cabs do not work this out for you.</p>
<p>This automatic stop is called a penalty brake. It lasts until the train is stationary; then press <kbd>Z</kbd> to reset and release the brakes as usual. Automatic block signals enforce speed through the cab signal, but only controlled signals enforce a complete stop. On slippery rail, and more so on a downgrade, that stop begins earlier, because the wheels cannot brake as hard. The simulator knows the grip and allows for it, which is a choice made here and not taken from the real system. Lower speed limits ahead do not allow for it: brake early for those on leaves. The autopilot brakes earlier on slippery rail too.</p></section>

<section id="sound"><h2>Sounds</h2>
<p>There are two groups: System sounds are short and each means something, and Train sounds are the train itself, running all the time. Mute System with <kbd>M</kbd> and Train with <kbd>K</kbd>, or in the menu under Settings, where each also has a volume. 100% is the loudest there is, and 50% sounds about half as loud. The horn, the bell and the levers follow the train's volume. A short ding lets you hear a new volume, as the train is silent while the menu is open. A muted group comes back at the volume it had, or at the one you pick by moving its slider. Your choices are remembered in this browser. Everything the System sounds tell you is also shown on screen.</p>
<table><tr><th>System</th><th>Meaning</th></tr>${rows([
    ['Two soft notes the same', 'Something ahead needs braking: the panel says how much'],
    ['Two notes falling', 'The cab signal dropped: press <kbd>Z</kbd> or brake'],
    ['Two notes rising', 'The cab signal improved'],
    ['Ticks', 'A countdown is in its last 8 seconds. They get faster and higher in the last 2'],
    ['Two quick notes the same', 'Too fast: brake. Repeats until you brake to at least ' + n(SAFETY.suppression * 100) + '%. If a countdown is running, ticks follow instead'],
    ['High, low, high', 'The alerter wants <kbd>Z</kbd> or any control'],
    ['Click with a soft note', 'Alarm answered'],
    ['Three notes falling', 'Penalty brake: the train is stopping itself'],
    ['Three notes rising', 'Doors open at a stop on the way'],
    ['One long note', 'Doors closed: release the brakes and go'],
    ['Four notes rising', 'You have arrived'],
    ['One short ding', 'How loud a group is after you moved its volume, for System or Train'],
  ])}</table>
<table><tr><th>Train</th><th>Meaning</th></tr>${rows([
    ['Small clicks', 'A lever leaving 0%, passing each 10%, or reaching its end, which sounds deeper'],
    ['Two clicks', 'Direction or rail changed, or the emergency brake reset'],
    ['Air', 'Penalty brake'],
    ['Thump and air', 'Emergency brake'],
    ['Soft whine that rises with speed', 'The gears of the motors, pulling or braking; louder the harder they work'],
    ['Steady note and deep hum', 'The electronics and transformer feeding the motors, clearest as you set off'],
    ['Rushing hum', 'Cooling fans, which wind up slowly when the motors work hard'],
    ['Rumble, roar and hiss', 'Wheels on the rails, pulsing as they turn, and wind. Louder under bridges'],
    ['Quick knocks', 'Each axle crossing the insulated joint in the rails at a signal'],
    ['Long hiss, then puffs', 'Air leaving as the brakes go on or come off, down to the last of it from each car'],
    ['Squeal', 'Brakes in the last moments before a stop, or wheels in a tight curve'],
    ['Clunk', 'Slack between the coaches running in or out'],
    ['Low throb, then a blast', 'The compressor refilling the air supply, and letting its water out when it stops'],
    ['Soft hiss', 'Sand on the rails, or rain'],
    ['Fast bell beside the line', 'A level crossing with gates, from about 25 seconds before you reach it'],
  ])}</table>
<p>Hold <kbd>F</kbd> for the horn, and press <kbd>B</kbd> to turn the bell on or off. The rule at road crossings is two long, one short and one long, starting 15 to 20 seconds before. Neither affects your score. What you hear depends on the camera: the train fades with distance, and beside the line its pitch falls as it passes. The train steps back for a moment when an alarm sounds. The train sounds the same when the trip runs faster than 1x; only what it passes comes sooner. Everything is silent while paused.</p></section>

<section id="brakes"><h2>Air brakes</h2>
<p>A pipe charged to ${AIR.pipe} psi runs the length of the train. Lowering its pressure applies the brakes, so a broken pipe stops the train. Full service lowers it by ${AIR.fullReduction} psi and puts ${AIR.fullCylinder} psi in the cylinders; emergency empties it and gives ${AIR.emergencyCylinder} psi. Each change travels from car to car, and the brakes can be released in steps.</p>
<p>The locomotive's motors take over its share of normal braking above walking pace and return energy to the wire. They do not help in emergency. Each application uses air: the compressor starts below ${AIR.mainMin} psi and stops at ${AIR.mainMax} psi. The separate locomotive brake (<kbd>E</kbd> / <kbd>Q</kbd>) holds only the locomotive.</p></section>

<section id="power"><h2>Power</h2>
<table>${rows([
    ['Locomotive weight', `${n(ACS64.mass / 1000)} tonnes`],
    ['Starting pull', kN(TRACTION.maxEffort)],
    ['Peak power', MW(TRACTION.peakPower)],
    ['Continuous power', MW(TRACTION.continuousPower)],
    ['Top speed', `${TRACTION.maxSpeed} mph`],
    ['Coach weight, with passengers', `${n(AMFLEET.mass / 1000)} tonnes`],
  ])}</table>
<p>Pull falls with speed: above about ${n(TRACTION.corner.speed / MPH)} mph the locomotive is limited by power. At full power the motors heat up over about ${n(TRACTION.thermalTime / 60)} minutes and then drop to continuous power. Air resistance, rolling resistance, curves and hills are applied to every vehicle separately, and vehicles are joined by couplers with a little slack.</p></section>

<section id="grip"><h2>Grip</h2>
<p>Steel wheels on steel rail grip only by turning slightly faster or slower than the train moves. Ask for too much and they slip or slide, and grip falls. Every axle is simulated, and automatic slip control eases off when it happens. <kbd>O</kbd> changes the rail, and the weather with it: sunny, overcast with everything wet, or damp and mostly cloudy.</p>
<table>${rows([
    ['Dry', 'Enough grip for full power and full braking'],
    ['Wet', `About ${n((ADHESION.condition.wet / ADHESION.condition.dry) * 100)}% of dry grip: slips when starting, longer emergency stops`],
    ['Leaves', `About ${n((ADHESION.condition.leaves / ADHESION.condition.dry) * 100)}% of dry grip: stopping distances grow by more than half`],
  ])}</table>
<p>Sand (<kbd>X</kbd>) recovers about ${n(ADHESION.sandRecovery * 100)}% of the lost grip under the locomotive only. The locomotive's full starting pull is ${n((TRACTION.maxEffort / (ACS64.mass * G)) * 100)}% of its weight, so it is near the limit even on dry rail.</p></section>

<section id="route"><h2>The route</h2>
<p>Track positions, stations, platforms, streets, paths, speed limits and buildings come from OpenStreetMap, and ground heights from USGS laser surveys. The ground is covered with real aerial photos from the US Department of Agriculture, so the fields and gardens are the actual ones. Near the train, streets, sidewalks and driveways are drawn over it where the map has them, with their lanes and crosswalks, and grass and stones are added that are too fine for a photo. Further away you see the photo itself. Sharp photos load around the train as you go, smaller ones for a few kilometres ahead, and one coarse photo covers the distance. More than about 13 km from the line, where haze hides the detail, that photo and the hills are kept softer, so that there is less to download. Track, land, trees and buildings also load as you go, about 4 km ahead, and are freed behind you. If your connection is too slow to keep up, the train waits with the note “Loading the line ahead”, and no time passes. In the main menu, a region begins to load once you pick a station, a mode or a kind of trip, or point at Start, so the longer you choose, the less you wait; only looking at regions does not download them. Your browser keeps what it has downloaded for the next time, as long as it has room, and after an update only what changed is downloaded again. If the simulator is updated while you drive and the line ahead has changed, the train waits with a note to reload the page. The track bed is painted over with gravel, because trains and road bridges in the photos would otherwise lie flat across the rails. Trees stand where infrared aerial photos show them, tinted to match, and roofs wear the photo of the real roof. Courtyards that the map has are open. Roofs, shelters, stairs and ramps at most stations stand where the map has them. Where it lacks roofs or shelters, they follow descriptions by people who photographed the station, or its railroad; there are none where neither knows of any. Road bridges and footbridges are the mapped ones, over the line and up to about 300 m beside it. Where the map ends a road bridge short of the edge of a cutting or dip, it goes on to there. Side tracks lie at the height that the survey gives them, so yards and flyovers are on levels of their own. ${about.tracks} You are on track ${route.data.track}.</p>
<p>Distances below are measured the way you are going.</p>
<table><tr><th>Along the modelled line</th><th>Limit</th></tr>${rows(limits)}</table>
<table><tr><th>Station</th><th>Stop mark</th></tr>${rows(stations.map((s) => [s.name, `${n(s.mark / 1000, 2)} km`]))}</table></section>

<section id="accuracy"><h2>What is real and what is estimated</h2>
<p><b>From published sources:</b> track layout, speed limits, ground heights, aerial photos, positions of trees and bridges, the locomotive's weight, pull and power, and cab signal codes and speeds. From Amtrak's own manuals and standards: brake pipe pressure and reductions, the ${SAFETY.acknowledge} seconds to acknowledge a signal and the ${SAFETY.brakeWithin} to slow for it, and the ${SAFETY.alarmDelay}-second, 25% margin that warns you about limits and stops ahead. Coach size comes from federal reports.</p>
<p><b>Checked against published figures:</b> full service braking works out at about 2 mph per second and emergency at about 2.6, which meets Amtrak's specification for its coaches and stays under the limit in a federal study of Amfleet cars.</p>
<p><b>Estimated:</b> brake cylinder pressures and timings, how braking is shared between vehicles, grip levels, running resistance, passengers' weight, the speeds at which the train stops itself, the ${SAFETY.notice} seconds of warning you always get before it does so for a track limit, and the alerter, whose timing each railroad chooses. ${about.signals} Most building heights are guesses${about.buildings ? `, except that ${about.buildings}` : ''}. Large buildings get the walls of a warehouse, unless the map gives them four floors or more, calls them offices, homes or a hotel, or shows a courtyard of some size in them. Bridge shapes, heights and supports, street widths, curbs and lines, the bays in car parks and the cars in them, which are laid out along the driving lanes on the map, the cars along streets, which stand on every ordinary street unless the map says no parking, the colors and types of those cars and how full each car park is, which change every time the game is loaded, the gates at level crossings (crossings for staff only have none unless the map says so) and the panels the rails lie in there, ground texture, tree heights, how long the lower limit through a switch lasts, fences, which stand closer to the track where a street leaves less room, the buffers where sidings end, the land right beside streets, which is evened out as the survey is too coarse for curbs and ditches, the walls between a raised line and the streets beside and below it, and below streets that lie high beside a track, a platform or another street, between tracks at different heights and at the ends of bridges, the paving between the halves of a divided road where little room is left there, the height of storage tanks, wall colors, windows and doors are placed by rule. So are, at most stations, the lamps, benches, bins, ticket machines, notice cases and railings on the platforms, the posts, steelwork, lights and height of roofs, the glass of shelters, the piers below platforms, and the concrete under masts that stand beside a raised platform. The colors of roofs and posts are known at some stations, in rough shades. Where the map lays a building over a platform, as at Rahway, it is cut back so that there is room to walk. Those stations have no signs with their names: the map shows where you are. Roads are lifted where needed to clear the trains and wires, and come down on ramps along the mapped road.</p>
<p><b>Sky and light:</b> the sky is calculated from how air scatters sunlight, with clouds made by rule. The sun always stands where it would on a summer morning, about ${n(SUN_HEIGHT)}° up in the south-east, and does not move. The aerial photos were taken in sunlight, so some shadows in them do not match the ones drawn here.</p>
<p><b>The map at the left:</b> the line, stations, streets and side tracks are where OpenStreetMap has them, with small bends of streets left out. Streets are known only for some hundred metres to either side of the line, so the empty parts further out are not empty in reality. Water is worked out from ground heights: flat land at sea level. Its edges are therefore rough, and rivers and lakes higher up are missing. Of side by side main tracks, only the one you are on is drawn.</p>
<p><b>Overhead wires:</b> the contact wire runs at the height of the raised pantograph. ${about.wires}</p>
<p><b>Trains:</b> the models are the work of hobbyists, adjusted here to the real length, width and height. The wheels turn at the simulated wheel speed, so you can see them slip or slide. The spacing of the trucks follows the models and differs slightly from the physics.</p>
<p><b>The cab:</b> no free model of it was found, so it is made here, after an official photograph of the first of these locomotives and the builder's brochure. As in the real one: the seat on the right, the split windscreen with its post, the gray-green desk, the order of the screens, the black throttle that widens to the top, the brake handle with its dark red grip across a flat stem, the smaller black one for the locomotive, the slotted plates and drums they come out of, and left of the throttle a short arm with a black ball on a hub of bare metal. That this is the reverser is a guess, as its labels cannot be read. The slope and size of the windows follow the model of the locomotive. Our own: what each screen shows and how it is drawn, which way the brake handles and the reverser move, the little lever for the horn and the switch for the bell (the real cab has two dark switches near there, but what they do is not known), the marks beside the levers, the blocks they stand on, the small lamp that lights the desk in tunnels, the plain doors and walls beside the seat with the frames of their windows, the handles and the small box there, and all measurements inside. Behind the seat there is only a bare wall, so you cannot turn that far. The desk stands higher and further forward than it should, so that you see its screens above the panel. Labels are few, the camera screen on the right is off, and the wipers rest, as no rain falls here even when the rail is wet. Real engineers also brake by pulling the throttle back past zero; here it only gives power. Sunlight comes in through the windows where the sun stands, but trees, bridges and platform roofs outside do not shade it.</p>
<p><b>Sounds:</b> all are made by the browser; none are recordings. Alarms are made up, to be quick and friendly: real ones are harsher. The horn plays the published notes of the Nathan K5LA, a common American horn; which one this locomotive carries was not confirmed. When the train's sounds play follows the simulation, but how they sound, and how fast the bells ring, are estimates. The train ahead makes no sound.</p>
<p><b>Trips:</b> the stations are real, but the timetable, the train ahead and which signals are red at first are this simulator's own.</p>
<p><b>Asking for help:</b> messages can pass faster than you can read them. Switch on Debug log in the menu (<kbd>Esc</kbd>), under Help, and the game writes down each message, limit and key press, with when, where and how long it stayed. If something in the scenery cannot be drawn, it is left out so that the rest goes on, and the log says what it was. Copy or save the log there and send it along with your question. It is kept in this browser only and is never sent anywhere by itself. Besides your driving it names only the version, your browser and the size of the window. Anything older than ${LOG_DAYS} days is removed when the game opens, and the oldest lines go once it is long.</p>
<p><b>Not there yet:</b> ${about.missing}, accurate buildings at most stations, water, falling rain and wipers that clear it, night, opening doors and passengers: at a stop on the way you see only the countdown.</p></section>

<section id="credits"><h2>Credits</h2>
<p>${versionHtml()}. This site always runs the latest build.</p>
<p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors, ODbL. ${about.buildingCredit ? `${about.buildingCredit} ` : ''}Elevation: USGS 3DEP. Aerial photos: USDA National Agriculture Imagery Program, through USGS The National Map. Cab signal codes: Wikipedia. Locomotive figures: Siemens and Wikipedia.</p>
<p>Locomotive model: <a href="https://sketchfab.com/3d-models/amtrak-cities-sprinter-0464d9762dd647ff81bec2e1a165fed3" target="_blank">Amtrak Cities Sprinter</a> by Mavis_Ow. Coach model: <a href="https://sketchfab.com/3d-models/budd-amfleet-1-d15f8406899b43a4b4e97a8a736b22ee" target="_blank">Budd Amfleet 1</a> by scaxfphi876. Both are used under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank">CC BY 4.0</a> and were modified: rescaled, split into moving parts, and given new coach wheels and materials.</p>
<p>A personal project, not connected with ${about.owners}. Not for training or operational use.</p></section>`;
}
