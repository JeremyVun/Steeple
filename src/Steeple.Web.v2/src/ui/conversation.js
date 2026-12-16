import { el, replaceChildren } from './dom.js';
import { messageWhen } from './guest/copy.js';
import { bookingFor, getApplication, threadFor } from '../data/store.js';
import { bus, state } from '../core/bus.js';
import { openApplication, sendMessage } from '../data/correspondence.js';
import { onSessionChange, currentUser } from '../data/session.js';
import { setMessagesOpen } from '../core/router.js';

export function createConversation({ host, onBack, onRefresh }) {
  const drafts = new Map();
  const sending = new Set();
  let owner = currentUser()?.id;
  let id;
  let signature;
  let initialScroll = true;
  const back = el('button', {
    type: 'button', class: host ? 'linkish sheet__up' : 'linkish opened__up',
    dataset: { action: 'back' }, onclick: onBack,
  });
  const details = el('button', { type: 'button', dataset: { panel: 'details' }, onclick: () => choose(false) }, 'Details');
  const messages = el('button', { type: 'button', dataset: { panel: 'messages' }, onclick: () => choose(true) }, 'Messages');
  const options = el('div', { class: 'conversation__options', role: 'group', 'aria-label': 'View' }, [details, messages]);
  const bar = el('div', { class: 'conversation__bar' }, [back, options]);
  const title = el('h1', { class: 'conversation__title' });
  const context = el('p', { class: 'conversation__context' });
  const list = el('ol', { class: 'thread__list', 'aria-label': 'Messages', tabindex: '0' });
  const box = el('textarea', {
    id: host ? 'reply-body' : 'letter-reply', rows: 2, maxlength: 2000,
    'aria-label': 'Message', placeholder: 'Write a message…',
    oninput: () => {
      if (box.value) drafts.set(id, box.value);
      else drafts.delete(id);
      updateSend();
    },
  });
  const send = el('button', {
    type: 'button', class: 'pill pill--primary', dataset: { action: 'send-reply' }, onclick: submit,
  });
  const error = el('p', { class: 'conversation__error', role: 'alert' });
  const composer = el('div', { class: host ? 'thread__reply' : 'reply' }, [box, send]);
  const latest = el('button', {
    type: 'button', class: 'conversation__latest', hidden: true,
    onclick: () => {
      list.scrollTop = list.scrollHeight;
      list.focus({ preventScroll: true });
      checkLatest();
    },
  }, 'New messages ↓');
  const panel = el('section', { class: 'thread conversation', hidden: true }, [title, context, list, latest, error, composer]);
  list.addEventListener('scroll', checkLatest);

  function checkLatest() {
    if (panel.hidden || state.view !== 'letter' || !list.clientHeight || document.hidden || state.applicationId !== id || host !== (state.mode === 'host')) return;
    if (list.scrollHeight - list.scrollTop - list.clientHeight > 4) return;
    latest.hidden = true;
    if (list.querySelector('.thread__item')) bus.emit('messages:seen', { applicationId: id });
  }

  onSessionChange(() => {
    if (owner === currentUser()?.id) return;
    owner = currentUser()?.id;
    drafts.clear();
    box.value = '';
    id = null;
    list.replaceChildren();
  });

  bus.on('notifications:arrived', async ({ rows }) => {
    if (!id || state.view !== 'letter' || state.applicationId !== id || host !== (state.mode === 'host')) return;
    const target = id;
    const bookingId = getApplication(target)?.bookingId ?? bookingFor(target)?.id;
    const matches = rows.some(({ payload }) =>
      payload?.applicationId === target || payload?.deepLink === '/inbox/applications/' + target ||
      (bookingId && (payload?.bookingId === bookingId || payload?.deepLink === '/bookings/' + bookingId))
    );
    if (!matches) return;
    const answer = await openApplication(target);
    if (answer.ok && state.view === 'letter' && state.applicationId === target && id === target) onRefresh(target);
  });

  function updateSend() {
    box.readOnly = sending.has(id);
    send.disabled = box.readOnly || !box.value.trim();
    send.textContent = box.readOnly ? 'Sending…' : 'Send';
  }

  async function submit() {
    const target = id;
    const text = box.value.trim();
    if (!text || sending.has(target)) return;
    sending.add(target);
    error.textContent = '';
    updateSend();
    try {
      const result = await sendMessage(target, text).catch(() => ({
        ok: false, problem: 'Couldn’t send your message. Try again.',
      }));
      if (result.ok) drafts.delete(target);
      if (target !== id) return;
      if (!result.ok) {
        error.textContent = result.problem;
        return;
      }
      box.value = '';
      initialScroll = true;
      onRefresh(target);
    } finally {
      sending.delete(target);
      updateSend();
    }
  }

  function choose(open) {
    setMessagesOpen(open);
    display(open);
  }

  function display(open) {
    panel.hidden = !open;
    details.setAttribute('aria-pressed', String(!open));
    messages.setAttribute('aria-pressed', String(open));
    if (open && initialScroll && list.clientHeight) {
      list.scrollTop = list.scrollHeight;
      initialScroll = false;
    }
    if (open) checkLatest();
  }

  function update(app, { origin, name, room, writable, loading = false, problem = '' }) {
    if (app.id !== id) {
      id = app.id;
      box.value = drafts.get(id) ?? '';
      error.textContent = '';
      signature = null;
      latest.hidden = true;
      initialScroll = true;
    }
    back.textContent = origin === 'desk' ? '← Requests' : '← Inbox';
    title.textContent = name;
    context.textContent = room;
    const items = threadFor(id);
    options.hidden = !writable && !items.length && !loading;
    composer.hidden = !writable;
    updateSend();
    const next = JSON.stringify([items, loading, name, problem]);
    if (signature !== next) {
      signature = next;
      const top = list.scrollTop;
      if (list.clientHeight && list.scrollHeight - top - list.clientHeight < 32) initialScroll = true;
      if (!initialScroll && items.length > list.querySelectorAll('.thread__item').length) latest.hidden = false;
      replaceChildren(list, items.length ? items.map((item) => {
        const mine = item.sender === (host ? 'host' : 'guest');
        return el('li', { class: 'thread__item', dataset: { mine: String(mine) } }, [
          el('span', { class: 'visually-hidden', text: mine ? 'You' : name }),
          el('p', { class: 'thread__body', text: item.body }),
          el('p', { class: 'conversation__by', text: messageWhen(item.sentAt) }),
        ]);
      }) : [el('li', { class: 'conversation__empty', text: loading ? 'Loading messages…' : problem || 'No messages yet' })]);
      list.scrollTop = top;
    }
    display(!options.hidden && Boolean(history.state?.messages));
  }
  return { bar, panel, update };
}
