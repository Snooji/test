// Dev-only page (client/ui-demo.html): every component, plus a sample Home and Pause. Not a build input.
import { initUi, focusFirst, ScreenFrame, Button, Tabs, OptionRow, Card, Dialog, Toast, Banner, ListRow, PromptBar, Field, Panel, Group } from './components.js';

initUi();
const app = document.getElementById('app');
const say = (text) => () => Toast({ text });
const quit = () => Dialog({ title: 'Quit the move?', body: 'Your crew keeps going without you.', confirmLabel: 'Quit', danger: true, onConfirm: say('You quit') }).open(app);

const gallery = () => ({
  title: 'UI kit',
  kicker: 'Components',
  content: [Group('ui-rows',
    Panel({ title: 'Buttons', children: [Group('ui-actions',
      Button({ label: 'Primary', variant: 'primary', onClick: say('Primary') }),
      Button({ label: 'Secondary', icon: 'users', onClick: say('Secondary') }),
      Button({ label: 'Quiet', variant: 'quiet', icon: 'settings' }),
      Button({ label: 'Danger', variant: 'danger', onClick: quit }),
      Button({ label: 'Disabled', disabled: true }))] }),
    OptionRow({ label: 'Difficulty (stepper)', options: ['Easy', 'Normal', 'Hard'], value: 'Normal' }),
    OptionRow({ label: 'Round length (segmented)', type: 'segmented', options: ['3 min', '5 min', 'Full load'] }),
    OptionRow({ label: 'Music (slider)', type: 'slider', value: 60, format: (v) => `${v}%` }),
    OptionRow({ label: 'Screen shake (toggle)', type: 'toggle', value: true }),
    modeCards(), playCards(),
    ListRow({ name: 'Robin', state: 'In lobby', actions: [
      Button({ label: 'Invite', small: true, onClick: say('Invite sent') }),
      Button({ label: 'Block', variant: 'danger', small: true, onClick: quit })] }),
    Panel({ title: 'Fields', children: [Group('ui-rows',
      Field({ label: 'Crew name', maxLength: 24 }),
      Field({ label: 'Room code', value: 'AB', error: 'A room code has 5 letters.' }))] }),
    Group('ui-actions',
      Button({ label: 'Open dialog', onClick: () => Dialog({ title: 'Start the move?', body: 'Everyone in the lobby is ready.', confirmLabel: 'Start', onConfirm: say('Starting') }).open(app) }),
      Button({ label: 'Show toast', icon: 'copy', onClick: say('Code copied') }),
      Button({ label: 'Error toast', onClick: () => Toast({ text: 'Could not connect', tone: 'danger' }) }),
      Button({ label: 'Show banner', onClick: () => Banner({ text: 'Robin invited you', actionLabel: 'Join', onAction: say('Joining') }) })),
  )],
  primary: Button({ label: 'Start', variant: 'primary', icon: 'play', onClick: say('Start') }),
});

const column = (...kids) => {
  const c = Group('ui-rows', kids);
  c.style.width = 'max(280px, calc(var(--ui-px) * 520))';
  c.style.maxWidth = '100%';
  return c;
};

const home = () => ({
  title: 'Just Move It',
  content: [column(
    Button({ label: 'Quick play', variant: 'primary', icon: 'play', onClick: say('Quick play') }),
    Button({ label: 'Play modes', icon: 'gamepad-2', onClick: () => show('play') }),
    Button({ label: 'Crew', icon: 'users', onClick: () => show('crew') }),
    Button({ label: 'Locker', icon: 'id-card', onClick: () => show('locker') }),
    Button({ label: 'Settings', icon: 'settings', onClick: () => show('settings') }))],
});

const pause = () => ({
  title: 'Paused',
  content: [column(
    Button({ label: 'Resume', icon: 'play', onClick: () => show('gallery') }),
    Button({ label: 'Settings', icon: 'settings', onClick: () => show('settings') }),
    Button({ label: 'How to play' }),
    Button({ label: 'Quit', variant: 'danger', icon: 'log-out', onClick: quit }))],
  onBack: () => show('gallery'),
});

// the game's real modes and play types (client/src/main.js, CONTRACTS and renderContracts), with its own mode art
const wide = (opts) => { const c = Card(opts); c.classList.add('ui-card-wide'); return c; };
const pickOne = (list) => {
  const group = Group('ui-cards', list.map((o) => wide({ ...o, selected: o.selected ?? false, onClick: (e) =>
    group.querySelectorAll('.ui-card:not(:disabled)').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget))) })));
  return group;
};
const art = (name) => `/jmi-components/job/art-${name}.png`;
const modeCards = () => pickOne([
  { title: 'Full load', state: 'Pack the whole house. No clock.', image: art('full'), selected: true },
  { title: 'Sabotage', state: '4 to 6 movers, one wrecker.', image: art('sabotage') },
  { title: 'Contracts', state: 'Daily, weekly and tournament.', image: art('contract') }]);
const playCards = () => pickOne([
  { title: 'Solo vs AI', state: 'You against the computer.', icon: 'user', selected: true },
  { title: 'Unranked', state: 'Public or private crew.', icon: 'users' },
  { title: 'Ranked', state: 'Not available yet.', icon: 'lock', disabled: true }]);

const play = () => ({
  title: 'Play modes',
  content: [Group('ui-rows',
    OptionRow({ label: 'Where', type: 'segmented', options: ['Solo & online', 'Couch co-op', 'Training'] }),
    modeCards(),
    playCards(),
    OptionRow({ label: 'Crew', type: 'segmented', options: ['Public', 'Private'] }),
    OptionRow({ label: 'AI difficulty', type: 'segmented', options: ['Easy', 'Normal', 'Hard'], value: 'Normal' }))],
  primary: Button({ label: 'Start move', variant: 'primary', icon: 'play', onClick: say('Starting') }),
  onBack: () => show('gallery'),
});

// Crew & Record, Locker and Settings, with the game's labels (starside-menu.js, index.html). Sample numbers only.
const back = () => show('home');
const rows = (...kids) => Group('ui-rows', kids);
const seg = (label, options, value) => OptionRow({ label, type: 'segmented', options, value });
const onOff = (label, value = true) => OptionRow({ label, type: 'toggle', value });
const sections = (items, render) => { // a second row of tabs that swaps what is under it
  const body = Group('ui-rows', []);
  const draw = (id) => body.replaceChildren(...render[id]());
  const tabs = Tabs({ items: items.map((t) => ({ id: t, label: t })), onChange: draw });
  draw(items[0]);
  tabs.style.marginBottom = 'calc(var(--ui-px) * 24)';
  return Group('ui-rows', [tabs, body]);
};
const stat = (name, state) => ListRow({ name, state, actions: [] });

const crew = () => ({
  title: 'Crew & Record',
  kicker: 'Probationary Mover',
  content: [rows(
    Group('ui-cards', [['Box Handler', '300 XP to go', 'id-card'], ['0', 'Moves completed', 'check'], ['0', 'Wins', 'gift'],
      ['0', 'Pieces loaded', 'copy'], ['10 / 25', 'Movers unlocked', 'users'], ['1 / 35', 'Suits unlocked', 'lock']]
      .map(([title, state, icon]) => wide({ title, state, icon }))),
    seg('Contract board', ['Daily', 'Weekly', 'Tournament']),
    seg('Scores from', ['Everyone', 'Friends']),
    stat('No scores yet', 'Be the first!'))],
  primary: Button({ label: 'Play contract', variant: 'primary', icon: 'play', onClick: say('Starting contract') }),
  onBack: back,
});

const movers = () => pickOne([['Nova', 'nova'], ['Cosmo', 'cosmo'], ['Glorp', 'glorp'], ['Zibble', 'zibble'], ['Rivet', 'rivet'], ['Sprig', 'sprig']].map(([title, id], i) => ({ title, state: i ? 'Unlocked' : 'Equipped', image: `/chars/${id}.png`, selected: !i })));
const locker = () => ({
  title: 'Locker',
  content: [sections(['Movers', 'Suits', 'Colors', 'Gear'], {
    Movers: () => [movers()],
    Suits: () => [stat('Suits', '1 / 35 unlocked')],
    Colors: () => [stat('Colors', 'Not drawn yet in this demo')],
    Gear: () => [stat('Gear', 'Not drawn yet in this demo')],
  })],
  primary: Button({ label: 'Equip', variant: 'primary', icon: 'check', onClick: say('Equipped') }),
  onBack: back,
});

const settings = () => ({
  title: 'Settings',
  content: [sections(['Audio', 'Graphics', 'Controls', 'General'], {
    Audio: () => [onOff('Sound effects'), onOff('Music'),
      OptionRow({ label: 'Effects volume', type: 'slider', value: 80, format: (v) => `${v}%` }),
      OptionRow({ label: 'Music volume', type: 'slider', value: 60, format: (v) => `${v}%` })],
    Graphics: () => [OptionRow({ label: 'Language', options: ['English', 'Español', 'Français', 'Português'], value: 'English' }),
      seg('Graphics', ['Auto', 'Sharp', 'Fast']), seg('Camera', ['Close', 'Normal', 'Far'], 'Normal'), seg('Camera view', ['Overhead', 'Shoulder']),
      seg('Text size', ['Normal', 'Large', 'Extra large']), onOff('Reduced motion', false), onOff('High contrast', false), onOff('Screen shake')],
    Controls: () => [onOff('Tap instead of hold', false), onOff('Guidance arrow')],
    General: () => [onOff('Starside moving tips, offers & company news', false),
      Group('ui-actions', Button({ label: 'Switch employee', onClick: say('Switch employee') }), Button({ label: 'Install the app', onClick: say('Install the app') }))],
  })],
  onBack: back,
});

const screens = { gallery, play, home, pause, crew, locker, settings };
function show(id) {
  const tabs = Tabs({ selected: id, onChange: show, items: [{ id: 'gallery', label: 'Components' }, { id: 'play', label: 'Play modes' }, { id: 'home', label: 'Home' }, { id: 'pause', label: 'Pause' }] });
  const prompts = PromptBar([{ action: 'confirm', label: 'Select' }, { action: 'back', label: 'Back' }, { action: 'tabs', label: 'Tabs' }]);
  const frame = ScreenFrame({ ...screens[id](), tabs, prompts });
  app.replaceChildren(frame);
  focusFirst(frame);
  history.replaceState(null, '', `#${id}`);
}
show(screens[location.hash.slice(1)] ? location.hash.slice(1) : 'gallery');
// screenshot helpers: ?pad shows controller focus, ?dialog opens a dialog, ?toasts shows the messages
const want = new URLSearchParams(location.search);
if (want.has('pad')) { document.documentElement.classList.add('padnav'); focusFirst(app); }
if (want.has('dialog')) quit();
if (want.has('toasts')) { Toast({ text: 'Code copied' }); Toast({ text: 'Could not connect', tone: 'danger' }); Banner({ text: 'Robin invited you', actionLabel: 'Join', onAction: say('Joining') }); }
if (want.has('bottom')) [...document.querySelector('.ui-frame-content > .ui-rows').children].slice(0, -2).forEach((e) => e.remove()); // only the last two blocks
if (want.has('still')) document.head.append(Object.assign(document.createElement('style'), { textContent: '.ui-stack { display: none }' }));
