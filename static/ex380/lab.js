import { labs } from './labs.js';

const stateKey = 'redhat-study.ex380.v1';
const fourHours = 4 * 60 * 60 * 1000;
const byId = id => document.getElementById(id);
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
};
let state = { checks: {}, deadline: null };
try {
  const saved = JSON.parse(localStorage.getItem(stateKey));
  if (saved && typeof saved === 'object') {
    if (saved.checks && typeof saved.checks === 'object') state.checks = saved.checks;
    if (Number.isFinite(saved.deadline)) state.deadline = saved.deadline;
  }
} catch { /* Practice remains available without browser storage. */ }
const persist = () => {
  try { localStorage.setItem(stateKey, JSON.stringify(state)); } catch { /* No persistence. */ }
};
const refreshProgress = () => {
  const quizCount = labs.filter(lab => lab.checks.every(([key]) => state.checks[lab.id + ':' + key] === true)).length;
  byId('progress').textContent = `${quizCount} of ${labs.length} labs self-checked`;
};
function drawer(title) {
  const details = make('details');
  const body = make('div', null, 'drawer');
  details.append(make('summary', title), body);
  return [details, body];
}
for (const [index, lab] of labs.entries()) {
  const number = String(index + 1).padStart(2, '0');
  const link = make('a', `${number} · ${lab.title}`);
  link.href = '#' + lab.id;
  byId('lab-nav').append(link);
  const section = make('section', null, 'lab');
  section.id = lab.id;
  section.setAttribute('aria-labelledby', lab.id + '-title');
  const heading = make('h2', lab.title);
  heading.id = lab.id + '-title';
  section.append(make('p', `LAB ${number} / ${lab.objective}`, 'eyebrow'), heading, make('p', lab.brief));
  section.append(make('h3', 'Starting conditions'));
  const fixtures = make('ul');
  lab.fixtures.forEach(fixture => fixtures.append(make('li', fixture)));
  section.append(fixtures, make('h3', 'Pass criteria'));
  const checks = make('ul', null, 'checks');
  for (const [key, criterion] of lab.checks) {
    const stateId = lab.id + ':' + key;
    const checkbox = make('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.checks[stateId] === true;
    checkbox.addEventListener('change', () => {
      state.checks[stateId] = checkbox.checked;
      persist();
      refreshProgress();
    });
    const label = make('label');
    label.append(checkbox, make('span', criterion));
    const item = make('li');
    item.append(label);
    checks.append(item);
  }
  section.append(checks);
  const [hint, hintBody] = drawer('Show hint');
  hintBody.append(make('p', lab.hint));
  const [guide, guideBody] = drawer('Show walkthrough and verification');
  for (const step of lab.steps) {
    guideBody.append(make('h3', step.title), make('p', step.note));
    if (step.code) {
      const pre = make('pre');
      pre.tabIndex = 0;
      pre.setAttribute('aria-label', step.title + ' code');
      pre.append(make('code', step.code));
      guideBody.append(pre);
    }
  }
  section.append(hint, guide);
  byId('labs').append(section);
}
refreshProgress();
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();

function refreshTimer() {
  const active = state.deadline !== null;
  const seconds = Math.ceil(Math.max(0, active ? state.deadline - Date.now() : fourHours) / 1000);
  const pad = number => String(number).padStart(2, '0');
  byId('timer').textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
  byId('start').disabled = active;
  byId('start').textContent = !active ? 'Start 4-hour timer' : seconds > 0 ? 'Timer running' : 'Time is up';
  byId('reset').hidden = !active;
}
byId('start').addEventListener('click', () => {
  state.deadline = Date.now() + fourHours;
  persist();
  refreshTimer();
});
byId('reset').addEventListener('click', () => {
  state.deadline = null;
  persist();
  refreshTimer();
  byId('start').focus();
});
refreshTimer();
setInterval(refreshTimer, 1000);
