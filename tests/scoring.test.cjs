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
    getTopPiece, executeEgyptMirage, finishGameByExhaustion };
})();`;

function createGame() {
  const elements = new Map();
  function element(tag = 'div') {
    const classes = new Set();
    return {
      tag, children: [], style: {}, dataset: {}, innerHTML: '', textContent: '',
      outerHTML: '<svg></svg>', className: '', value: '',
      classList: {
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        contains: name => classes.has(name),
        toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }
      },
      append(...children) { this.children.push(...children); },
      appendChild(child) { this.children.push(child); return child; },
      insertBefore(child) { this.children.push(child); },
      addEventListener() {},
      setAttribute() {},
      getAttribute() { return null; },
      querySelector() { return null; },
      querySelectorAll(selector) { return selector === '.cell' ? this.children : []; },
      remove() {}
    };
  }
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
  getElement('modeSelect').value = 'ai-aggressive';
  const storage = new Map();
  const sandbox = {
    document, console, setTimeout: () => 1, clearTimeout() {},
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
  return { game: sandbox.game, window: sandbox, getElement };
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
