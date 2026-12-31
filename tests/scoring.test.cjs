const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1]
  .replace(/data:image\/[^'"]+/g, 'data:,');
const startup = source.search(/  updateArmyResources\(\);\r?\n  renderFactions\(\);\r?\n  renderMercenaryDeck\(\);\r?\n\r?\n  const mercenaryTab/);
assert.notEqual(startup, -1);
const gameSource = source.slice(0, startup) + `
  globalThis.game = { state, executeMove, evaluateBoardLines, getAllLegalMoves, isKingAt,
    getTopPiece, executeEgyptMirage, finishGameByExhaustion, isAIPlayer, render, runAITurn,
    selectFaction: key => { selectedFactionKey = key; } };
})();`;

function createGame() {
  const elements = new Map();
  const timers = new Map();
  let timerId = 0;
  function element(tag = 'div') {
    const classes = new Set();
    const listeners = new Map();
    let html = '';
    return {
      tag, children: [], style: {}, dataset: {}, textContent: '',
      outerHTML: '<svg></svg>', className: '', value: '',
      set id(value) { this._id = value; elements.set(value, this); },
      get id() { return this._id; },
      set innerHTML(value) { html = value; this.children = []; },
      get innerHTML() { return html; },
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }
      },
      append(...children) { this.children.push(...children); },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      insertBefore(child) { child.parentNode = this; this.children.push(child); },
      addEventListener(type, listener, capture = false) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ listener, capture });
      },
      dispatchEvent(event) {
        event.target = this;
        let stopped = false;
        event.stopImmediatePropagation = () => { stopped = true; };
        const handlers = [...(listeners.get(event.type) || [])];
        handlers.sort((a, b) => Number(b.capture) - Number(a.capture));
        for (const handler of handlers) {
          handler.listener(event);
          if (stopped) break;
        }
      },
      setAttribute(name, value) { this[name] = value; },
      getAttribute(name) { return this[name] ?? null; },
      querySelector() { return null; },
      querySelectorAll(selector) { return selector === '.cell' ? this.children : []; },
      remove() {
        if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this);
      }
    };
  }
  const modeMarkup = html.match(/<select id="modeSelect"[^>]*>([\s\S]*?)<\/select>/)[0];
  const modeOptions = [...modeMarkup.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)]
    .map(([, value, label]) => ({ value, label }));
  const getElement = id => {
    if (!elements.has(id)) {
      const el = element();
      el.parentNode = element();
      elements.set(id, el);
    }
    return elements.get(id);
  };
  const document = {
    body: element('body'),
    getElementById: getElement,
    createElement: element,
    querySelector(selector) { return selector === '#botao-jogar svg' ? element('svg') : null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  getElement('modeSelect').value = modeOptions[0].value;
  const storage = new Map();
  const sandbox = {
    document, console, Image: class {},
    setTimeout(callback) { timers.set(++timerId, callback); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    }
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  vm.runInNewContext(gameSource, sandbox, { filename: 'index.html' });
  const { state } = sandbox.game;
  Object.assign(state, {
    mode: 'ai-aggressive', humanPlayer: 1, turn: 1,
    board: Array.from({ length: 9 }, () => []), hands: { 1: [], 2: [] },
    scores: { 1: 0, 2: 0 }, scoredLines: { 1: new Set(), 2: new Set() },
    gameOver: false, winner: null, winReason: '', history: [],
    boyExtraMoveDone: { 1: false, 2: false },
    abilityState: { remainingCharges: {}, tempModifiers: [], usedThisTurn: {} }
  });
  const click = target => target.dispatchEvent({ type: 'click', stopPropagation() {} });
  const changeMode = mode => {
    getElement('modeSelect').value = mode;
    getElement('modeSelect').dispatchEvent({ type: 'change' });
  };
  const runTimers = () => {
    const pending = [...timers.values()];
    timers.clear();
    pending.forEach(callback => callback());
  };
  return { game: sandbox.game, window: sandbox, getElement, modeOptions, modeMarkup, click, changeMode, runTimers, timers };
}

function card(owner, type, index) {
  const types = { CAS: [6, 'Castelo'], GIG: [5, 'Gigante'], CAV: [4, 'Cavaleiro'],
    ARQ: [3, 'Arqueiro'], ESP: [2, 'Espadachim'], MEN: [1, 'Menino'] };
  return { id: `p${owner}-${index}`, uid: `p${owner}-${index}`, owner, type,
    level: types[type][0], name: types[type][1], icon: type, abilityId: null };
}

function campaign(window) {
  window.challengeTower = {
    active: true, phase: 6, phases: 12, totalScore: 0,
    enemySequence: ['reinoClassico', 'gauleses', 'feras', 'zulus', 'vikings', 'amazonas',
      'egipcios', 'gregos', 'romanos', 'otomanos', 'japoneses', 'mirmidoes']
  };
}

test('Amazonas: mover o Rei Menino revela duas diagonais e vence 30 a 10 antes do fim por esgotamento', () => {
  const { game, window, getElement } = createGame();
  const { state } = game;
  campaign(window);
  state.scores = { 1: 10, 2: 10 };
  state.scoredLines[1] = new Set([7]);
  state.board = [
    [card(1, 'ARQ', 0)], [card(1, 'ESP', 5), card(2, 'CAV', 1)], [card(2, 'CAS', 2)],
    [card(2, 'GIG', 3)], [card(1, 'CAS', 4), card(1, 'MEN', 40)], [],
    [card(1, 'GIG', 6)], [card(2, 'ARQ', 7)], [card(1, 'CAV', 8)]
  ];

  assert.equal(game.isKingAt(state.board, 4), true);
  assert.equal(state.scores[1], 10);
  assert.equal(state.scores[2], 10);
  assert.deepEqual([...state.scoredLines[1]], [7]);

  assert.equal(game.executeMove(1, 'board', 4, 2), true);
  assert.equal(game.getTopPiece(4).type, 'CAS');
  assert.equal(game.getTopPiece(2).type, 'MEN');
  assert.deepEqual([...state.scoredLines[1]].sort(), [6, 7]);
  assert.equal(state.scores[1], 30);
  assert.equal(state.scores[2], 10);
  assert.equal(getElement('scoreP1').textContent, 30);
  assert.equal(getElement('scoreP2').textContent, 10);
  assert.equal(game.getAllLegalMoves(1).length, 0);
  assert.equal(game.getAllLegalMoves(2).length, 0);
  assert.equal(state.gameOver, true);
  assert.equal(state.winner, 1);
  assert.match(state.winReason, /30 a 10/);
  assert.match(getElement('winnerTitle').innerHTML, /Vitória da Campanha/);
  assert.equal(getElement('campaignActions').children[0].textContent, 'Próxima Fase');
  assert.equal(window.challengeTower.active, true);
  assert.equal(window.challengeTower.totalScore, 30);
});

test('uma linha do adversário revelada pela jogada pontua e não pontua novamente enquanto ativa', () => {
  const { game } = createGame();
  const { state } = game;
  state.board[0] = [card(1, 'ARQ', 0)];
  state.board[4] = [card(1, 'CAS', 4), card(2, 'MEN', 40)];
  state.board[8] = [card(1, 'GIG', 8)];
  state.hands[2] = [card(2, 'ESP', 20)];
  state.turn = 2;

  assert.equal(game.executeMove(2, 'board', 4, 1), true);
  assert.equal(state.scores[1], 10);
  assert.equal(state.scores[2], 0);
  assert.deepEqual([...state.scoredLines[1]], [6]);
  assert.equal(game.getTopPiece(4).type, 'CAS');

  state.turn = 2;
  assert.equal(game.executeMove(2, 'hand', 0, 3), true);
  assert.equal(state.scores[1], 10);
  assert.deepEqual([...state.scoredLines[1]], [6]);
});

test('uma linha desfeita pode pontuar novamente, mas permanecer ativa não gera pontos extras', () => {
  const { game } = createGame();
  const { state } = game;
  state.board[0] = [card(1, 'ARQ', 0)];
  state.board[4] = [card(1, 'CAS', 4)];
  state.board[8] = [card(1, 'GIG', 8)];

  game.evaluateBoardLines();
  assert.equal(state.scores[1], 10);
  game.evaluateBoardLines();
  assert.equal(state.scores[1], 10);
  state.board[8].push(card(2, 'CAS', 80));
  game.evaluateBoardLines();
  assert.equal(state.scoredLines[1].size, 0);
  assert.equal(state.scores[1], 10);
  state.board[8].pop();
  game.evaluateBoardLines();
  assert.equal(state.scores[1], 20);
});

test('movimento especial também contabiliza linhas antes de verificar o fim do turno', () => {
  const { game } = createGame();
  const { state } = game;
  state.board[0] = [card(1, 'ARQ', 0)];
  state.board[1] = [card(1, 'CAS', 1)];
  state.board[1][0].abilityId = 'bencao_eterna';
  state.board[1][0].factionKey = 'egipcios';
  state.board[4] = [card(1, 'CAV', 4)];
  state.egyptMirageSource = 1;
  state.egyptMirageTargets = [8];

  assert.equal(game.executeEgyptMirage(8), true);
  assert.equal(game.getTopPiece(1), null);
  assert.equal(game.getTopPiece(8).type, 'CAS');
  assert.deepEqual([...state.scoredLines[1]], [6]);
  assert.equal(state.scores[1], 10);
  assert.equal(state.gameOver, false);
});

test('fim por esgotamento reavalia os topos antes de decidir o vencedor', () => {
  const { game } = createGame();
  game.state.scores = { 1: 10, 2: 10 };
  game.state.board[0] = [card(2, 'ARQ', 0)];
  game.state.board[4] = [card(2, 'CAV', 4)];
  game.state.board[8] = [card(2, 'GIG', 8)];

  game.finishGameByExhaustion();

  assert.equal(game.state.scores[2], 20);
  assert.equal(game.state.winner, 2);
  assert.match(game.state.winReason, /20 a 10/);
});

test('fim por esgotamento mantém empate real na campanha', () => {
  const { game, window, getElement } = createGame();
  campaign(window);
  game.state.scores = { 1: 10, 2: 10 };
  game.finishGameByExhaustion();
  assert.equal(game.state.gameOver, true);
  assert.equal(game.state.winner, null);
  assert.equal(getElement('winnerTitle').textContent, 'Campanha encerrada');
  assert.equal(window.challengeTower.active, false);
});

test('menu em cascata oferece quatro modos e seleciona o 1x1 local sem IA para nenhum jogador', () => {
  const { game, getElement, modeOptions, modeMarkup, changeMode } = createGame();
  assert.deepEqual(modeOptions, [
    { value: 'ai-casual', label: '1P vs IA (Casual)' },
    { value: 'ai-aggressive', label: '1P vs IA (Agressiva)' },
    { value: 'ai-expert', label: '1P vs IA (Expert)' },
    { value: 'pvp', label: '2 Jogadores Local (1x1)' }
  ]);
  assert.doesNotMatch(modeMarkup, /\bhidden\b/);
  assert.doesNotMatch(html, /data-game-mode|class="mode-buttons"/);
  game.selectFaction('reinoClassico');
  game.state.hands[1] = [card(1, 'CAS', 0)];

  changeMode('pvp');

  assert.equal(getElement('modeSelect').value, 'pvp');
  assert.equal(game.state.mode, 'pvp');
  assert.equal(game.state.humanPlayer, 1);
  assert.equal(game.isAIPlayer(1), false);
  assert.equal(game.isAIPlayer(2), false);
  assert.equal(getElement('colorSelect').style.display, 'none');
  assert.equal(getElement('p2Label').textContent, 'Vermelho (P2)');
  assert.equal(getElement('p2HandTitle').textContent, 'Mão do Vermelho (P2)');
});

test('cliques na reserva e no tabuleiro alternam P1 e P2 sem agendar jogada automática', () => {
  const { game, getElement, changeMode, click, runTimers, timers } = createGame();
  game.selectFaction('reinoClassico');
  game.state.hands[1] = [card(1, 'CAS', 0)];
  changeMode('pvp');
  timers.clear();
  game.state.hands[1] = [card(1, 'CAS', 0), card(1, 'GIG', 1)];
  game.state.hands[2] = [card(2, 'CAS', 2), card(2, 'GIG', 3)];
  game.render();

  click(getElement('handP2').children[0]);
  assert.equal(game.state.selected, null);
  click(getElement('handP1').children[0]);
  assert.equal(game.state.selected.index, 0);
  click(getElement('boardGrid').children[0]);
  assert.equal(game.getTopPiece(0).owner, 1);
  assert.equal(game.state.turn, 2);
  assert.equal(timers.size, 0);
  game.runAITurn();
  assert.equal(game.state.turn, 2);
  assert.equal(game.state.hands[2].length, 2);

  click(getElement('handP1').children[0]);
  assert.equal(game.state.selected, null);
  click(getElement('handP2').children[0]);
  assert.equal(game.state.selected.index, 0);
  click(getElement('boardGrid').children[8]);
  assert.equal(game.getTopPiece(8).owner, 2);
  assert.equal(game.state.turn, 1);
  assert.equal(timers.size, 0);
  runTimers();
  assert.equal(game.state.turn, 1);
  assert.equal(game.state.hands[1].length, 1);
  assert.equal(game.state.hands[2].length, 1);
  assert.match(getElement('statusBanner').innerHTML, /Azul \(P1\)/);
});

test('as dificuldades continuam agendando a IA e mudá-las para local cancela o timer pendente', () => {
  const { game, getElement, changeMode, runTimers, timers } = createGame();
  for (const [index, mode] of ['ai-casual', 'ai-aggressive', 'ai-expert'].entries()) {
    game.selectFaction('reinoClassico');
    game.state.board = Array.from({ length: 9 }, () => []);
    game.state.hands = { 1: [card(1, 'CAS', 0), card(1, 'GIG', 1)], 2: [card(2, 'CAS', 2)] };
    changeMode(mode);
    assert.equal(game.state.mode, mode);
    assert.equal(getElement('p2Label').textContent, ['Vermelho (IA Casual)', 'Vermelho (IA Agressiva)', 'Vermelho (IA Expert)'][index]);
    assert.equal(getElement('p2HandTitle').textContent, ['Reserva do Vermelho (IA Casual)', 'Reserva do Vermelho (IA Agressiva)', 'Reserva do Vermelho (IA Expert)'][index]);
    assert.equal(getElement('colorSelect').style.display, 'inline-block');
    assert.equal(game.isAIPlayer(1), false);
    assert.equal(game.isAIPlayer(2), true);
    game.state.hands = { 1: [card(1, 'CAS', 0), card(1, 'GIG', 1)], 2: [card(2, 'CAS', 2)] };
    assert.equal(game.executeMove(1, 'hand', 0, 0), true);
    assert.equal(game.state.turn, 2);
    assert.equal(timers.size, 1);
    runTimers();
    assert.equal(game.state.turn, 1);
    assert.equal(game.state.hands[2].length, 0);
    assert.equal(timers.size, 0);
  }

  game.state.turn = 1;
  game.state.board = Array.from({ length: 9 }, () => []);
  game.state.hands = { 1: [card(1, 'CAS', 2)], 2: [card(2, 'CAS', 3)] };
  game.executeMove(1, 'hand', 0, 0);
  assert.equal(timers.size, 1);
  game.selectFaction('reinoClassico');
  changeMode('pvp');
  assert.equal(timers.size, 0);
  assert.equal(game.state.turn, 1);
  assert.equal(game.isAIPlayer(2), false);
  assert.equal(getElement('colorSelect').style.display, 'none');
});

test('Novo Jogo lê o seletor e inicia a partida no modo selecionado', () => {
  const { game, getElement, click } = createGame();
  game.selectFaction('reinoClassico');
  getElement('modeSelect').value = 'ai-expert';
  click(getElement('newGameBtn'));
  assert.equal(game.state.mode, 'ai-expert');
  assert.equal(getElement('armySelectionModal').classList.contains('open'), true);
  assert.equal(getElement('p2Label').textContent, 'Vermelho (IA Expert)');
  click(getElement('startClassicMode'));
  assert.equal(game.state.mode, 'ai-expert');
  assert.equal(game.state.hands[1].length, 6);
  assert.equal(game.isAIPlayer(2), true);

  getElement('modeSelect').value = 'pvp';
  click(getElement('newGameBtn'));
  assert.equal(game.state.mode, 'pvp');
  assert.equal(getElement('p2Label').textContent, 'Vermelho (P2)');
  click(getElement('startClassicMode'));
  assert.equal(game.state.mode, 'pvp');
  assert.equal(game.isAIPlayer(2), false);
  assert.equal(getElement('armySelectionModal').classList.contains('open'), false);
});
