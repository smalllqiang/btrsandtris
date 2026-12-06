import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { SoundEngine } from './audio';
import {
  BOARD_H,
  BOARD_W,
  type ColorId,
  type ThemeName,
} from './game/constants';
import { SandtrisGame, type GameEvent } from './game/engine';
import { BoardRenderer } from './game/renderer';
import { SHAPES, trimMatrix } from './game/shapes';
import { loadSettings, saveSettings } from './storage';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
}

interface DragState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startPieceX: number;
  moved: boolean;
  dropped: boolean;
  startedAt: number;
}

/** Downward swipe distance (CSS px) that triggers an immediate drop. */
const SWIPE_DROP_DISTANCE = 30;
/** How much more vertical than horizontal a drop swipe must be. */
const SWIPE_DROP_DOMINANCE = 1.2;

const COLOR_NAMES: Record<ColorId, string> = {
  1: '红',
  2: '黄',
  3: '蓝',
  4: '绿',
};

const COLOR_VARS: Record<ColorId, string> = {
  1: 'var(--sand-red)',
  2: 'var(--sand-yellow)',
  3: 'var(--sand-blue)',
  4: 'var(--sand-green)',
};

const numberFormatter = new Intl.NumberFormat('en-US');

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

function formatScore(value: number): string {
  return numberFormatter.format(Math.max(0, Math.floor(value)));
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const settings = loadSettings();
const sound = new SoundEngine();
sound.enabled = settings.sound;

const layout = byId<HTMLElement>('layout');
const boardFrame = byId<HTMLDivElement>('boardFrame');
const playfield = byId<HTMLDivElement>('playfield');
const canvas = byId<HTMLCanvasElement>('boardCanvas');
const sidebar = byId<HTMLElement>('sidebar');
const nextPreview = byId<HTMLDivElement>('nextPreview');
const scoreValue = byId<HTMLElement>('scoreValue');
const timeValue = byId<HTMLElement>('timeValue');
const bestValue = byId<HTMLElement>('bestValue');
const comboBadge = byId<HTMLElement>('comboBadge');
const pauseButton = byId<HTMLButtonElement>('pauseButton');
const pauseLabel = byId<HTMLElement>('pauseLabel');
const restartButton = byId<HTMLButtonElement>('restartButton');
const settingsButton = byId<HTMLButtonElement>('settingsButton');
const themeToggle = byId<HTMLButtonElement>('themeToggle');
const startOverlay = byId<HTMLDivElement>('startOverlay');
const pauseOverlay = byId<HTMLDivElement>('pauseOverlay');
const gameOverOverlay = byId<HTMLDivElement>('gameOverOverlay');
const startButton = byId<HTMLButtonElement>('startButton');
const resumeButton = byId<HTMLButtonElement>('resumeButton');
const againButton = byId<HTMLButtonElement>('againButton');
const finalScore = byId<HTMLElement>('finalScore');
const finalTime = byId<HTMLElement>('finalTime');
const recordBadge = byId<HTMLElement>('recordBadge');
const warningLine = byId<HTMLElement>('warningLine');
const warningLabel =
  warningLine.querySelector<HTMLElement>('.warning-label');
const fxLayer = byId<HTMLDivElement>('fxLayer');
const settingsDialog =
  byId<HTMLDialogElement>('settingsDialog');
const closeSettingsButton =
  byId<HTMLButtonElement>('closeSettingsButton');
const doneSettingsButton =
  byId<HTMLButtonElement>('doneSettingsButton');
const soundToggle = byId<HTMLButtonElement>('soundToggle');
const installButton = byId<HTMLButtonElement>('installButton');
const resetScoreButton =
  byId<HTMLButtonElement>('resetScoreButton');
const resetHint = byId<HTMLElement>('resetHint');
const liveStatus = byId<HTMLElement>('liveStatus');
const toast = byId<HTMLElement>('toast');
const metaThemeColor = document.querySelector<HTMLMetaElement>(
  'meta[name="theme-color"]',
);
const themeChoiceButtons =
  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]');

const renderer = new BoardRenderer(canvas);
const game = new SandtrisGame({
  highScore: settings.highScore,
  onEvent: handleGameEvent,
});

let lastScoreText = '';
let lastTimeText = '';
let lastBestText = '';
let lastPhase = '';
let lastCombo = 0;
let drag: DragState | null = null;
let toastTimer = 0;
let installPrompt: BeforeInstallPromptEvent | null = null;
let resumeAfterSettings = false;
let resetArmed = false;
let resetTimer = 0;
const heldDirections = new Set<'left' | 'right'>();

function handleGameEvent(event: GameEvent): void {
  switch (event.type) {
    case 'phase':
      syncPhase();
      if (event.phase === 'paused' && !settingsDialog.open) {
        window.setTimeout(() => {
          if (game.phase === 'paused' && !settingsDialog.open) {
            resumeButton.focus({ preventScroll: true });
          }
        }, 80);
      }
      if (event.phase === 'running' || event.phase === 'idle') {
        playfield.classList.remove('is-danger');
        if (warningLabel) warningLabel.textContent = '警戒线';
      }
      break;

    case 'spawn':
      renderNextPreview(event.next);
      break;

    case 'rotate':
      sound.play('rotate');
      break;

    case 'harddrop':
      sound.play('drop');
      break;

    case 'lock':
      sound.play('lock');
      if (event.hard) {
        burstAt(
          event.x / BOARD_W,
          event.y / BOARD_H,
          event.color as ColorId,
          5,
        );
      }
      break;

    case 'clear':
      handleClear(event);
      break;

    case 'danger':
      playfield.classList.toggle('is-danger', event.danger);
      if (warningLabel) {
        warningLabel.textContent = event.danger ? '危险' : '警戒线';
      }
      if (event.danger) {
        showToast('沙堆接近警戒线');
      }
      break;

    case 'highscore':
      settings.highScore = event.score;
      saveSettings(settings);
      syncBest();
      break;

    case 'gameover':
      handleGameOver(event);
      break;
  }
}

function handleClear(event: Extract<GameEvent, { type: 'clear' }>): void {
  sound.play('clear', event.combo);
  burstAt(
    event.centerX,
    event.centerY,
    event.color as ColorId,
    event.combo > 1 ? 24 : 18,
  );
  showScoreFloat(
    event.points,
    event.centerX,
    event.centerY,
    event.color as ColorId,
  );

  if (event.combo > 1) {
    showComboFloat(event.combo, event.centerX, event.centerY);
  }

  shakeBoard();

  const colorName = COLOR_NAMES[event.color as ColorId] ?? '';
  liveStatus.textContent =
    `消除 ${event.grains} 粒${colorName}沙，` +
    `获得 ${formatScore(event.points)} 分` +
    (event.combo > 1 ? `，${event.combo} 连击` : '');
}

function handleGameOver(
  event: Extract<GameEvent, { type: 'gameover' }>,
): void {
  finalScore.textContent = formatScore(event.score);
  finalTime.textContent = formatTime(event.elapsed);
  recordBadge.hidden = !event.newRecord;
  settings.highScore = event.highScore;
  saveSettings(settings);
  syncBest();
  playfield.classList.remove('is-danger');
  if (warningLabel) warningLabel.textContent = '警戒线';
  sound.play('gameover');
  toast.classList.remove('is-visible');
  liveStatus.textContent =
    `游戏结束，本局得分 ${formatScore(event.score)}，` +
    `用时 ${formatTime(event.elapsed)}。`;
  window.setTimeout(() => {
    if (game.phase === 'gameover') {
      againButton.focus({ preventScroll: true });
    }
  }, 300);
}

function syncPhase(): void {
  const phase = game.phase;
  startOverlay.hidden = phase !== 'idle';
  pauseOverlay.hidden = phase !== 'paused';
  gameOverOverlay.hidden = phase !== 'gameover';
  pauseButton.disabled = phase === 'idle' || phase === 'gameover';
  pauseButton.classList.toggle('is-paused', phase === 'paused');
  pauseLabel.textContent = phase === 'paused' ? '继续' : '暂停';
  playfield.classList.toggle('is-playing', phase === 'running');
  if (phase !== 'running') {
    drag = null;
    heldDirections.clear();
    game.setMoveDirection(0);
    playfield.classList.remove('is-dragging');
  }
  lastPhase = phase;
}

function syncUi(): void {
  const scoreText = formatScore(game.score);
  if (scoreText !== lastScoreText) {
    lastScoreText = scoreText;
    scoreValue.textContent = scoreText;
  }

  const timeText = formatTime(game.elapsed);
  if (timeText !== lastTimeText) {
    lastTimeText = timeText;
    timeValue.textContent = timeText;
  }

  const bestText = formatScore(game.highScore);
  if (bestText !== lastBestText) {
    lastBestText = bestText;
    bestValue.textContent = bestText;
  }

  const combo = game.comboTimer > 0 ? game.combo : 0;
  if (combo !== lastCombo) {
    lastCombo = combo;
    comboBadge.hidden = combo < 2;
    comboBadge.textContent = combo > 1 ? `×${Math.min(combo, 8)}` : '';
  }

  if (game.phase !== lastPhase) syncPhase();
}

function syncBest(): void {
  const bestText = formatScore(game.highScore);
  lastBestText = bestText;
  bestValue.textContent = bestText;
  resetHint.textContent = `当前 ${bestText}`;
}

function renderNextPreview(shapeIndex: number): void {
  const shape = SHAPES[shapeIndex];
  if (!shape) return;

  const matrix = trimMatrix(shape.matrix);
  const width = matrix[0]?.length ?? 0;
  const height = matrix.length;

  nextPreview.replaceChildren();
  nextPreview.setAttribute(
    'aria-label',
    `下一个方块：${shape.name}，${COLOR_NAMES[shape.color]}色`,
  );

  const shapeGrid = document.createElement('div');
  shapeGrid.className = 'next-shape';
  shapeGrid.style.setProperty(
    '--next-shape-width',
    `${(Math.max(width, height) / 4) * 100}%`,
  );
  shapeGrid.style.setProperty(
    '--next-shape-ratio',
    `${width} / ${height}`,
  );
  shapeGrid.style.gridTemplateColumns = `repeat(${width}, 1fr)`;
  shapeGrid.style.gridTemplateRows = `repeat(${height}, 1fr)`;

  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const cell = document.createElement('span');
      cell.className = 'next-cell';
      if (matrix[row][col]) {
        cell.classList.add('is-filled');
        cell.style.setProperty('--cell-color', COLOR_VARS[shape.color]);
      }
      shapeGrid.append(cell);
    }
  }

  nextPreview.append(shapeGrid);
}

function startNewGame(): void {
  sound.unlock();
  sound.play('start');
  drag = null;
  heldDirections.clear();
  game.setMoveDirection(0);
  clearEffects();
  playfield.classList.remove('is-danger');
  if (warningLabel) warningLabel.textContent = '警戒线';
  game.start();
  syncPhase();
  syncUi();
  if (
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
  ) {
    document.activeElement.blur();
  }
}

function togglePause(): void {
  if (game.phase === 'running' || game.phase === 'paused') {
    game.togglePause();
    sound.unlock();
  }
}

function updateDirection(): void {
  const left = heldDirections.has('left');
  const right = heldDirections.has('right');
  game.setMoveDirection(left === right ? 0 : left ? -1 : 1);
}

function applyTheme(theme: ThemeName, persist = true): void {
  settings.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  metaThemeColor?.setAttribute(
    'content',
    theme === 'light' ? '#f0eadf' : '#0d0c0b',
  );
  renderer.setTheme(theme);

  themeChoiceButtons.forEach((button) => {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset.themeChoice === theme),
    );
  });

  themeToggle.setAttribute(
    'aria-label',
    theme === 'dark' ? '切换到白天主题' : '切换到黑夜主题',
  );

  if (persist) {
    settings.highScore = game.highScore;
    saveSettings(settings);
  }
}

function toggleTheme(): void {
  applyTheme(settings.theme === 'dark' ? 'light' : 'dark');
}

function openSettings(): void {
  if (settingsDialog.open) return;
  resetArmed = false;
  resetHint.textContent = `当前 ${formatScore(game.highScore)}`;
  resetScoreButton.classList.remove('is-confirming');
  syncSettingsControls();
  settingsDialog.showModal();
  if (game.phase === 'running') {
    resumeAfterSettings = true;
    game.pause('settings');
  } else {
    resumeAfterSettings = false;
  }
}

function closeSettings(): void {
  if (settingsDialog.open) settingsDialog.close();
}

function syncSettingsControls(): void {
  themeChoiceButtons.forEach((button) => {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset.themeChoice === settings.theme),
    );
  });
  soundToggle.setAttribute('aria-checked', String(settings.sound));
  resetHint.textContent = `当前 ${formatScore(game.highScore)}`;
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 2200);
}

function showScoreFloat(
  points: number,
  x: number,
  y: number,
  color: ColorId,
): void {
  const element = document.createElement('span');
  element.className = 'score-float';
  element.textContent = `+${formatScore(points)}`;
  element.style.left = `${clamp(x, 0.2, 0.8) * 100}%`;
  element.style.top = `${clamp(y, 0.25, 0.7) * 100}%`;
  element.style.setProperty('--score-color', COLOR_VARS[color]);
  fxLayer.append(element);
  window.setTimeout(() => element.remove(), 950);
}

function showComboFloat(combo: number, x: number, y: number): void {
  const element = document.createElement('span');
  element.className = 'combo-float';
  element.textContent = `COMBO ×${Math.min(combo, 8)}`;
  element.style.left = `${clamp(x, 0.2, 0.8) * 100}%`;
  element.style.top = `${clamp(y - 0.09, 0.18, 0.65) * 100}%`;
  fxLayer.append(element);
  window.setTimeout(() => element.remove(), 1050);
}

function burstAt(
  x: number,
  y: number,
  color: ColorId,
  count: number,
): void {
  const rect = playfield.getBoundingClientRect();
  const centerX = clamp(x, 0.02, 0.98) * rect.width;
  const centerY = clamp(y, 0.02, 0.98) * rect.height;

  for (let i = 0; i < count; i += 1) {
    const particle = document.createElement('span');
    particle.className = 'sand-particle';
    const angle = Math.random() * Math.PI * 2;
    const distance = 16 + Math.random() * Math.max(30, rect.width * 0.28);
    const duration = 520 + Math.random() * 420;

    particle.style.left = `${centerX}px`;
    particle.style.top = `${centerY}px`;
    particle.style.setProperty('--particle-color', COLOR_VARS[color]);
    particle.style.setProperty(
      '--particle-x',
      `${Math.cos(angle) * distance}px`,
    );
    particle.style.setProperty(
      '--particle-y',
      `${Math.sin(angle) * distance + 26}px`,
    );
    particle.style.setProperty(
      '--particle-rotate',
      `${Math.round(Math.random() * 240 - 120)}deg`,
    );
    particle.style.setProperty(
      '--particle-duration',
      `${Math.round(duration)}ms`,
    );
    particle.style.opacity = '1';
    fxLayer.append(particle);
    window.setTimeout(() => particle.remove(), duration + 80);
  }
}

function shakeBoard(): void {
  boardFrame.classList.remove('is-shaking');
  // Restart the animation even when clears happen in quick succession.
  void boardFrame.offsetWidth;
  boardFrame.classList.add('is-shaking');
  window.setTimeout(() => boardFrame.classList.remove('is-shaking'), 260);
}

function clearEffects(): void {
  fxLayer.replaceChildren();
}

function layoutGame(): void {
  const layoutWidth = layout.clientWidth;
  const layoutHeight = layout.clientHeight;
  if (layoutWidth <= 0 || layoutHeight <= 0) return;

  const sidebarWidth = sidebar.getBoundingClientRect().width;
  const computedLayout = getComputedStyle(layout);
  const gap = Number.parseFloat(computedLayout.columnGap) || 0;
  const computedFrame = getComputedStyle(boardFrame);
  const framePadding =
    (Number.parseFloat(computedFrame.paddingLeft) || 0) +
    (Number.parseFloat(computedFrame.paddingTop) || 0);

  const availableWidth = layoutWidth - sidebarWidth - gap;
  if (availableWidth <= 0) return;

  const innerWidth = Math.max(
    96,
    Math.floor(
      Math.min(
        availableWidth - framePadding,
        (layoutHeight - framePadding) / 2,
      ),
    ),
  );

  const frameWidth = innerWidth + framePadding;
  const frameHeight = innerWidth * 2 + framePadding;
  boardFrame.style.width = `${frameWidth}px`;
  boardFrame.style.height = `${frameHeight}px`;
  sidebar.style.height = `${innerWidth * 2}px`;
}

function scheduleLayout(): void {
  window.requestAnimationFrame(layoutGame);
}

function isDropSwipe(deltaX: number, deltaY: number): boolean {
  return (
    deltaY >= SWIPE_DROP_DISTANCE &&
    deltaY >= Math.abs(deltaX) * SWIPE_DROP_DOMINANCE
  );
}

function onPointerDown(event: PointerEvent): void {
  if (!event.isPrimary) return;
  if (event.button !== undefined && event.button !== 0) return;
  if (game.phase !== 'running' || !game.active) return;
  if ((event.target as Element).closest('.overlay')) return;

  drag = {
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startPieceX: game.active.x,
    moved: false,
    dropped: false,
    startedAt: performance.now(),
  };
  playfield.setPointerCapture?.(event.pointerId);
  playfield.classList.add('is-dragging');
  if (event.pointerType !== 'mouse') event.preventDefault();
}

function onPointerMove(event: PointerEvent): void {
  if (!drag || drag.pointerId !== event.pointerId) return;
  const deltaX = event.clientX - drag.startClientX;
  const deltaY = event.clientY - drag.startClientY;

  if (drag.dropped) return;
  if (Math.hypot(deltaX, deltaY) > 6) drag.moved = true;

  if (
    drag.moved &&
    game.phase === 'running' &&
    game.active &&
    isDropSwipe(deltaX, deltaY)
  ) {
    drag.dropped = true;
    playfield.classList.remove('is-dragging');
    game.hardDrop();
    if (event.pointerType !== 'mouse') event.preventDefault();
    return;
  }

  // A downward swipe is a drop gesture, not a sideways drag.
  if (
    drag.moved &&
    game.phase === 'running' &&
    game.active &&
    deltaY >= Math.abs(deltaX) * SWIPE_DROP_DOMINANCE
  ) {
    return;
  }

  if (drag.moved && game.phase === 'running' && game.active) {
    const rect = playfield.getBoundingClientRect();
    const boardDelta = (deltaX / rect.width) * BOARD_W;
    game.dragTo(drag.startPieceX + boardDelta);
    if (event.pointerType !== 'mouse') event.preventDefault();
  }
}

function onPointerUp(event: PointerEvent): void {
  if (!drag || drag.pointerId !== event.pointerId) return;

  const completedDrag = drag;
  drag = null;
  playfield.classList.remove('is-dragging');
  if (playfield.hasPointerCapture?.(event.pointerId)) {
    playfield.releasePointerCapture(event.pointerId);
  }

  const deltaX = event.clientX - completedDrag.startClientX;
  const deltaY = event.clientY - completedDrag.startClientY;

  if (
    !completedDrag.dropped &&
    game.phase === 'running' &&
    game.active &&
    isDropSwipe(deltaX, deltaY)
  ) {
    game.hardDrop();
    if (event.pointerType !== 'mouse') event.preventDefault();
    return;
  }

  if (
    completedDrag.moved ||
    performance.now() - completedDrag.startedAt > 360 ||
    game.phase !== 'running' ||
    !game.active
  ) {
    return;
  }

  game.rotate();
  if (event.pointerType !== 'mouse') event.preventDefault();
}

function onPointerCancel(): void {
  if (drag && playfield.hasPointerCapture?.(drag.pointerId)) {
    playfield.releasePointerCapture(drag.pointerId);
  }
  drag = null;
  playfield.classList.remove('is-dragging');
}

function onKeyDown(event: KeyboardEvent): void {
  if (settingsDialog.open) return;

  const target = event.target as HTMLElement | null;
  const interactive = Boolean(
    target?.closest('button, a, input, select, textarea'),
  );

  if (event.code === 'KeyP') {
    event.preventDefault();
    togglePause();
    return;
  }

  if (game.phase === 'idle' || game.phase === 'gameover') {
    if (
      !interactive &&
      (event.code === 'Enter' || event.code === 'NumpadEnter')
    ) {
      event.preventDefault();
      startNewGame();
    }
    return;
  }

  if (game.phase === 'paused') {
    if (
      !interactive &&
      (event.code === 'Enter' || event.code === 'Space')
    ) {
      event.preventDefault();
      togglePause();
    }
    return;
  }

  if (game.phase !== 'running') return;

  switch (event.code) {
    case 'ArrowLeft':
      event.preventDefault();
      heldDirections.add('left');
      updateDirection();
      break;
    case 'ArrowRight':
      event.preventDefault();
      heldDirections.add('right');
      updateDirection();
      break;
    case 'ArrowDown':
      event.preventDefault();
      if (!event.repeat) game.hardDrop();
      break;
    case 'ArrowUp':
    case 'KeyW':
    case 'KeyX':
      event.preventDefault();
      if (!event.repeat) game.rotate(1);
      break;
    case 'KeyZ':
      event.preventDefault();
      if (!event.repeat) game.rotate(-1);
      break;
    default:
      break;
  }
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.code === 'ArrowLeft') {
    heldDirections.delete('left');
    updateDirection();
  } else if (event.code === 'ArrowRight') {
    heldDirections.delete('right');
    updateDirection();
  }
}

function clearHeldKeys(): void {
  heldDirections.clear();
  game.setMoveDirection(0);
}

function wireEvents(): void {
  startButton.addEventListener('click', startNewGame);
  againButton.addEventListener('click', startNewGame);
  resumeButton.addEventListener('click', togglePause);
  pauseButton.addEventListener('click', togglePause);
  restartButton.addEventListener('click', startNewGame);
  settingsButton.addEventListener('click', openSettings);
  themeToggle.addEventListener('click', toggleTheme);

  closeSettingsButton.addEventListener('click', closeSettings);
  doneSettingsButton.addEventListener('click', closeSettings);

  settingsDialog.addEventListener('close', () => {
    resetArmed = false;
    resetHint.textContent = `当前 ${formatScore(game.highScore)}`;
    resetScoreButton.classList.remove('is-confirming');
    if (resumeAfterSettings && game.phase === 'paused') {
      game.resume();
    }
    resumeAfterSettings = false;
  });

  settingsDialog.addEventListener('click', (event) => {
    const rect = settingsDialog.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) closeSettings();
  });

  themeChoiceButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const theme = button.dataset.themeChoice;
      if (theme === 'light' || theme === 'dark') applyTheme(theme);
    });
  });

  soundToggle.addEventListener('click', () => {
    settings.sound = !settings.sound;
    sound.setEnabled(settings.sound);
    soundToggle.setAttribute('aria-checked', String(settings.sound));
    settings.highScore = game.highScore;
    saveSettings(settings);
    if (settings.sound) {
      sound.unlock();
      sound.play('rotate');
    }
  });

  resetScoreButton.addEventListener('click', () => {
    window.clearTimeout(resetTimer);
    if (!resetArmed) {
      resetArmed = true;
      resetScoreButton.classList.add('is-confirming');
      resetHint.textContent = '再次点击确认';
      resetTimer = window.setTimeout(() => {
        resetArmed = false;
        resetScoreButton.classList.remove('is-confirming');
        resetHint.textContent = `当前 ${formatScore(game.highScore)}`;
      }, 3200);
      return;
    }

    resetArmed = false;
    resetScoreButton.classList.remove('is-confirming');
    game.resetHighScore();
    settings.highScore = 0;
    saveSettings(settings);
    syncBest();
    showToast('最高分已重置');
  });

  installButton.addEventListener('click', async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      installButton.hidden = true;
    }
    installPrompt = null;
  });

  playfield.addEventListener('pointerdown', onPointerDown);
  playfield.addEventListener('pointermove', onPointerMove);
  playfield.addEventListener('pointerup', onPointerUp);
  playfield.addEventListener('pointercancel', onPointerCancel);
  playfield.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearHeldKeys);
  window.addEventListener('resize', scheduleLayout);
  window.visualViewport?.addEventListener('resize', scheduleLayout);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearHeldKeys();
      if (game.phase === 'running') game.pause('hidden');
    }
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as BeforeInstallPromptEvent;
    installButton.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installButton.hidden = true;
    showToast('已安装，可离线游玩');
  });

  new ResizeObserver(scheduleLayout).observe(layout);
}

function startLoop(): void {
  let last = performance.now();
  let accumulator = 0;
  const fixedStep = 1 / 60;

  const frame = (now: number): void => {
    const elapsed = Math.min((now - last) / 1000, 0.1);
    last = now;

    if (game.phase === 'running') {
      accumulator += elapsed;
      let steps = 0;
      while (accumulator >= fixedStep && steps < 8) {
        game.update(fixedStep);
        accumulator -= fixedStep;
        steps += 1;
      }
      if (steps === 8) accumulator = 0;
    } else {
      accumulator = 0;
    }

    renderer.draw(game);
    syncUi();
    window.requestAnimationFrame(frame);
  };

  window.requestAnimationFrame(frame);
}

function boot(): void {
  applyTheme(settings.theme, false);
  renderNextPreview(game.nextPiece);
  syncBest();
  syncPhase();
  syncUi();
  syncSettingsControls();
  wireEvents();
  layoutGame();
  scheduleLayout();
  document.fonts?.ready.then(scheduleLayout).catch(() => undefined);
  startLoop();

  registerSW({
    immediate: true,
    onOfflineReady() {
      try {
        if (sessionStorage.getItem('btrsandtris.offline-toast')) return;
        sessionStorage.setItem('btrsandtris.offline-toast', '1');
      } catch {
        // Ignore storage restrictions; the toast is not essential.
      }
      showToast('已缓存，可离线游玩');
    },
    onRegisterError(error) {
      console.warn('Service worker registration failed:', error);
    },
  });

  if (import.meta.env.DEV) {
    (
      window as unknown as {
        __sandtrisGame?: SandtrisGame;
        __sandtrisRenderer?: BoardRenderer;
      }
    ).__sandtrisGame = game;
    (
      window as unknown as {
        __sandtrisGame?: SandtrisGame;
        __sandtrisRenderer?: BoardRenderer;
      }
    ).__sandtrisRenderer = renderer;
  }
}

boot();
