import { apply, canUndo, currentState, isInProgress, undo, type Game } from '../game.ts';
import { RuleError, type Action } from '../money.ts';
import type { Store } from '../storage.ts';
import { centerView } from './center.ts';
import type { Center, Context, Dialog } from './context.ts';
import { close, dialogView, openPlayers } from './dialogs.ts';
import { h } from './dom.ts';
import { tableView } from './table.ts';

export type OfflineStatus = 'hidden' | 'checking' | 'ready' | 'failed';
const OFFLINE_TEXT: Record<OfflineStatus, string> = {
  hidden: '',
  checking: 'Getting ready for offline…',
  ready: 'Ready for offline use',
  failed: 'Not ready for offline use',
};

export interface App {
  setOffline(status: OfflineStatus): void;
  isInProgress(): boolean;
}

export function startApp(root: HTMLElement, store: Store, onNewGame: () => void): App {
  const loaded = store.load();
  let game: Game = loaded.game;
  let center: Center = { mode: 'idle' };
  let dialog: Dialog | null = null;
  let offline: OfflineStatus = 'hidden';
  let saveFailed = false;
  let notice: { text: string; kind: 'info' | 'error' } | null = null;
  let noticeTimer = 0;

  const portrait = matchMedia('(orientation: portrait)');
  const screen = h('div', { class: 'screen' });
  const modal = h('dialog', {});
  root.replaceChildren(screen, modal);

  /** Saves before anything is drawn, so what is on screen is already stored. */
  function commit(next: Game): void {
    game = next;
    try {
      store.save(game);
      saveFailed = false;
    } catch {
      saveFailed = true;
    }
  }

  function notify(text: string, kind: 'info' | 'error' = 'info'): void {
    notice = { text, kind };
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { notice = null; drawNotice(); }, kind === 'error' ? 6000 : 3000);
    drawNotice();
  }

  const ctx: Context = {
    get game() { return game; },
    get state() { return currentState(game); },
    get center() { return center; },
    set center(c) { center = c; },
    get dialog() { return dialog; },
    set dialog(d) { dialog = d; },
    act(action: Action) {
      try {
        commit(apply(game, action, Date.now()));
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        notify(e.message, 'error');
        return false;
      }
      notice = null;
      // An update reloads the page, which would lose anything that could not be saved.
      if (action.type === 'newGame' && !saveFailed) onNewGame();
      return true;
    },
    notify,
    render,
  };

  function undoLast(): void {
    const result = undo(game);
    if (!result) return;
    commit(result.game);
    center = { mode: 'idle' };
    notify(`Undid: ${result.undone}`);
    render();
  }

  function openAnte(): void {
    const { players, lastAnte } = ctx.state;
    const ids = players.filter((p) => p.status === 'playing' && p.stack > 0).map((p) => p.id);
    center = center.mode === 'ante' ? { mode: 'idle' } : { mode: 'ante', ids, amount: lastAnte ?? 0, keypad: false };
    render();
  }

  function openSettle(): void {
    if (ctx.state.pot > 0) notify('Pay out the pot before settling up.', 'error');
    else { center = { mode: 'idle' }; dialog = { kind: 'settle' }; }
    render();
  }

  function bar(): HTMLElement {
    const btn = (label: string, onclick: () => void, props = {}) =>
      h('button', { type: 'button', class: 'btn', onclick, ...props }, label);
    const hasPlayers = ctx.state.players.length > 0;
    return h('nav', { class: 'bar' },
      btn('Undo', undoLast, { disabled: !canUndo(game) }),
      btn('Ante', openAnte, { disabled: !ctx.state.players.some((p) => p.status === 'playing'), 'aria-pressed': String(center.mode === 'ante') }),
      btn('History', () => { dialog = { kind: 'history' }; render(); }),
      btn('Settle up', openSettle, { disabled: !hasPlayers }),
      btn('Table', () => openPlayers(ctx)),
      h('span', { class: `offline ${offline}`, 'data-testid': 'offline' }, OFFLINE_TEXT[offline]));
  }

  const noticeBox = h('div', { class: 'notice', role: 'status' });

  function drawNotice(): void {
    const text = notice?.text ?? '';
    if (noticeBox.textContent !== text) noticeBox.textContent = text;
    noticeBox.className = `notice ${notice ? `show ${notice.kind}` : ''}`;
    // An open dialog covers the page, so the message has to be inside it.
    const parent = modal.open ? modal : root;
    if (noticeBox.parentElement !== parent) parent.append(noticeBox);
  }

  function render(): void {
    if (center.mode === 'bet') {
      const { id } = center;
      if (ctx.state.players.find((p) => p.id === id)?.status !== 'playing') center = { mode: 'idle' };
    }
    screen.replaceChildren(
      ...(saveFailed ? [h('p', { class: 'alarm', role: 'alert' }, 'The last change could not be saved. Free up space on this iPad, and keep the app open.')] : []),
      tableView(ctx, centerView(ctx), portrait.matches),
      bar());

    const scroll = modal.querySelector('.sheet-body')?.scrollTop ?? 0;
    const sameKind = dialog !== null && modal.dataset['kind'] === dialog.kind;
    if (dialog) {
      modal.dataset['kind'] = dialog.kind;
      modal.replaceChildren(dialogView(ctx, dialog));
      if (!modal.open) {
        modal.showModal();
        // Do not pop up the keyboard just for looking.
        (document.activeElement as HTMLElement | null)?.blur();
      }
      if (sameKind) modal.querySelector('.sheet-body')!.scrollTop = scroll;
    } else {
      delete modal.dataset['kind'];
      modal.replaceChildren();
      if (modal.open) modal.close();
    }
    drawNotice();
  }

  modal.addEventListener('cancel', (e) => { e.preventDefault(); close(ctx); });
  // The first tap outside a text field only puts the keyboard away.
  let typing = false;
  modal.addEventListener('pointerdown', () => { typing = document.activeElement instanceof HTMLInputElement; });
  modal.addEventListener('click', (e) => {
    if (e.target !== modal) return;
    if (typing) (document.activeElement as HTMLElement | null)?.blur();
    else close(ctx);
  });
  portrait.addEventListener('change', render);
  // Another tab changed the game. Follow it rather than overwrite it.
  window.addEventListener('storage', () => {
    game = store.load().game;
    center = { mode: 'idle' };
    dialog = null;
    render();
  });

  render();
  if (loaded.status === 'recovered') notify('The latest save was damaged, so the one before it was loaded. Check the last action.', 'error');
  if (loaded.status === 'lost') notify('The saved game could not be read. A copy was kept, and a new table was opened.', 'error');

  return {
    setOffline(status) {
      offline = status;
      // Only this label: a full redraw could interrupt someone typing.
      const label = screen.querySelector('.offline');
      if (label) {
        label.className = `offline ${status}`;
        label.textContent = OFFLINE_TEXT[status];
      }
    },
    isInProgress: () => isInProgress(game),
  };
}
